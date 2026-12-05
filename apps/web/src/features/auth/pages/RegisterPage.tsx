import { useState } from 'react';
import type { FormEvent } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { ApiNetworkError } from '@/services/api';
import {
  Button,
  Checkbox,
  FormError,
  FormField,
  Input,
  PasswordInput,
} from '@/components/ui';
import { describeAuthError } from '../auth-errors';
import type { AuthErrorView } from '../auth-errors';
import { AuthCard } from '../components/AuthCard';
import { AuthLayout } from '../components/AuthLayout';
import { PasswordRequirements } from '../components/PasswordRequirements';
import { useAuth } from '../hooks/useAuth';
import { AUTH_ROUTES, resolveLandingPath } from '../routing';
import {
  hasErrors,
  normalizeEmail,
  pickFieldErrors,
  validateRegister,
} from '../validation';
import type { FieldErrors, RegisterField } from '../validation';

const REGISTER_FIELDS = [
  'fullName',
  'email',
  'citizenId',
  'password',
  'confirmPassword',
] as const;

/**
 * Public registration.
 *
 * There is no role selector anywhere on this screen by design: the API creates
 * every public account as a `DONOR`. Staff/admin accounts are provisioned by an
 * ADMIN in a later phase, never through self-registration.
 */
export function RegisterPage() {
  const { status, currentUser, register } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [citizenId, setCitizenId] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [acceptTerms, setAcceptTerms] = useState(false);
  const [errors, setErrors] = useState<FieldErrors<RegisterField>>({});
  const [formError, setFormError] = useState<AuthErrorView | null>(null);
  const [submitting, setSubmitting] = useState(false);

  if (status === 'loading') {
    return null;
  }
  if (currentUser) {
    return <Navigate to={resolveLandingPath(currentUser)} replace />;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;

    const values = {
      fullName,
      email,
      citizenId,
      password,
      confirmPassword,
      acceptTerms,
    };
    const nextErrors = validateRegister(values);
    setErrors(nextErrors);
    setFormError(null);
    if (hasErrors(nextErrors)) return;

    setSubmitting(true);
    try {
      const user = await register({
        fullName: fullName.trim(),
        email: normalizeEmail(email),
        citizenId: citizenId.trim(),
        password,
      });
      navigate(resolveLandingPath(user), { replace: true });
    } catch (error) {
      const described = describeAuthError(error);
      if (error instanceof ApiNetworkError) {
        described.message = 'Chưa xác nhận được kết quả đăng ký. Tài khoản có thể đã được tạo; vui lòng thử đăng nhập bằng email và mật khẩu vừa nhập.';
      }
      setFormError(described);
      setErrors(pickFieldErrors(described.fields, REGISTER_FIELDS));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <AuthLayout
      visualTitle="Trở thành người hiến máu"
      variant="register"
      visualLead="Tạo tài khoản để đăng ký đợt hiến máu, chọn khung giờ và theo dõi lịch sử hiến máu của bạn."
    >
      <AuthCard
        eyebrow="Đăng ký"
        title="Tạo tài khoản người hiến"
        footer={
          <div className="auth-card__links">
            <span>Đã có tài khoản? </span>
            <Link to={AUTH_ROUTES.login}>Đăng nhập</Link>
          </div>
        }
      >
        <form className="auth-card__form" onSubmit={handleSubmit} noValidate>
          <FormError message={formError?.message} />

          <FormField
            id="register-fullname"
            label="Họ và tên"
            required
            error={errors.fullName}
          >
            <Input
              name="fullName"
              autoComplete="name"
              placeholder="Nguyễn Văn A"
              value={fullName}
              onChange={(event) => setFullName(event.target.value)}
              disabled={submitting}
            />
          </FormField>

          <FormField
            id="register-email"
            label="Email"
            required
            error={errors.email}
          >
            <Input
              name="email"
              type="email"
              autoComplete="email"
              placeholder="ten@example.com"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              disabled={submitting}
            />
          </FormField>

          <FormField
            id="register-citizenid"
            label="Số CCCD (12 chữ số)"
            required
            error={errors.citizenId}
          >
            <Input
              name="citizenId"
              autoComplete="off"
              maxLength={12}
              placeholder="001200012345"
              value={citizenId}
              onChange={(event) =>
                setCitizenId(event.target.value.replace(/\D/g, ''))
              }
              disabled={submitting}
            />
          </FormField>

          <FormField
            id="register-password"
            label="Mật khẩu"
            required
            error={errors.password}
          >
            <PasswordInput
              name="password"
              autoComplete="new-password"
              placeholder="Tạo mật khẩu"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              disabled={submitting}
            />
          </FormField>

          <PasswordRequirements value={password} />

          <FormField
            id="register-confirm-password"
            label="Nhập lại mật khẩu"
            required
            error={errors.confirmPassword}
          >
            <PasswordInput
              name="confirmPassword"
              autoComplete="new-password"
              placeholder="Nhập lại mật khẩu"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              disabled={submitting}
            />
          </FormField>

          <Checkbox
            id="register-terms"
            checked={acceptTerms}
            onChange={(event) => setAcceptTerms(event.target.checked)}
            disabled={submitting}
            error={errors.acceptTerms}
          >
            Tôi đồng ý với điều khoản sử dụng và chính sách bảo mật thông tin
            sức khỏe.
          </Checkbox>

          <Button
            type="submit"
            block
            isLoading={submitting}
            loadingLabel="Đang tạo tài khoản…"
          >
            Tạo tài khoản
          </Button>
        </form>
      </AuthCard>
    </AuthLayout>
  );
}
