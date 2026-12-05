import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMockAuthService } from '@/features/auth/services/mock-auth.service';
import { renderWithAuth, signInAs } from '@/test/render';
import { CertificatesPage } from './DonorPages';

vi.mock('@/services/supabase', () => ({
  uploadCertificatePhoto: vi.fn().mockResolvedValue({ publicUrl: 'https://example.test/certificate.jpg' }),
}));

describe('physical certificate entry', () => {
  beforeEach(() => localStorage.clear());

  it('stores the fields printed on the photographed certificate without fabricated defaults', async () => {
    const user = userEvent.setup();
    const auth = createMockAuthService();
    await signInAs(auth, 'donor@example.local');
    await auth.updateProfile({ address: 'Địa chỉ trong tài khoản' });
    const getCurrentUser = auth.getCurrentUser.bind(auth);
    vi.spyOn(auth, 'getCurrentUser').mockImplementation(async () => {
      const account = await getCurrentUser();
      return account ? { ...account, dateOfBirth: '2000-01-02' } : null;
    });
    renderWithAuth(<CertificatesPage />, { service: auth });

    await user.click(screen.getByRole('button', { name: /Chụp \/ Tải ảnh chứng nhận mới/ }));
    const donor = await auth.getCurrentUser();
    expect(screen.getByLabelText('Giấy tờ tùy thân *')).toHaveValue(donor!.citizenId);
    expect(screen.getByLabelText('Họ và tên *')).toHaveValue(donor!.fullName);
    expect(screen.getByLabelText('Địa chỉ *')).toHaveValue('');
    expect(screen.getByLabelText('Ngày sinh *')).toHaveValue('2000-01-02');
    expect(screen.getByLabelText('Số sêri *')).toHaveValue('');
    expect(screen.getByLabelText('Lượng máu đã hiến (ml) *')).toHaveValue(null);
    expect(screen.getByLabelText('Nhóm máu (nếu có ghi)')).toHaveValue('');

    const fileInput = document.querySelector<HTMLInputElement>('input[type="file"]');
    expect(fileInput).not.toBeNull();
    await user.upload(fileInput!, new File(['photo'], 'certificate.jpg', { type: 'image/jpeg' }));
    await screen.findByAltText('Xem trước ảnh chụp');

    await user.clear(screen.getByLabelText('Giấy tờ tùy thân *'));
    expect(screen.getByLabelText('Giấy tờ tùy thân *')).toHaveValue('');
    await user.type(screen.getByLabelText('Giấy tờ tùy thân *'), '068205007226');
    await user.clear(screen.getByLabelText('Họ và tên *'));
    expect(screen.getByLabelText('Họ và tên *')).toHaveValue('');
    await user.type(screen.getByLabelText('Họ và tên *'), 'PHAM THANH PHONG');
    fireEvent.change(screen.getByLabelText('Ngày sinh *'), { target: { value: '2005-09-20' } });
    await user.type(screen.getByLabelText('Địa chỉ *'), 'Hà Nội');
    await user.type(screen.getByLabelText('Cơ sở tiếp nhận máu *'), 'Bệnh viện A');
    await user.type(screen.getByLabelText('Lượng máu đã hiến (ml) *'), '250');
    await user.type(screen.getByLabelText('Số sêri *'), '1234567');
    await user.click(screen.getByRole('button', { name: 'Lưu vào kho chứng nhận' }));

    await waitFor(() => expect(screen.getByText('1234567')).toBeInTheDocument());
    const [saved] = JSON.parse(localStorage.getItem(`blood_donor_physical_certs_${donor!.id}`)!) as Array<Record<string, unknown>>;
    expect(saved).toMatchObject({
      code: '1234567',
      identityNumber: '068205007226',
      holderName: 'PHAM THANH PHONG',
      birthDate: '2005-09-20',
      address: 'Hà Nội',
      facilityName: 'Bệnh viện A',
      volumeMl: 250,
      bloodGroup: '',
      imageUrl: 'https://example.test/certificate.jpg',
    });
  });
});
