import type { ReactNode } from 'react';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAuth } from '@/features/auth/hooks/useAuth';
import { createMockAuthService } from '@/features/auth/services/mock-auth.service';
import { renderWithAuth, signInAs } from '@/test/render';
import { useCampaignQuery } from './campaigns/hooks';
import { useWorkflowQuery } from './workflow/hooks';
import { useAdminQuery } from './admin/hooks';

type QueryHook = (
  key: string,
  fetcher: () => Promise<string>,
) => { data?: string; loading: boolean; retry: () => void };

function SignedIn({ children }: { children: ReactNode }) {
  const { currentUser } = useAuth();
  return currentUser ? children : null;
}

function Probe({ query, fetcher }: { query: QueryHook; fetcher: () => Promise<string> }) {
  const result = query('cache-test', fetcher);
  return (
    <div>
      <span>{result.loading ? 'loading' : result.data}</span>
      <button onClick={result.retry}>refresh</button>
    </div>
  );
}

describe.each([
  ['campaign', useCampaignQuery],
  ['workflow', useWorkflowQuery],
  ['admin', useAdminQuery],
] as const)('%s query cache', (_name, query) => {
  it('reuses a fresh result on return and refetches on explicit refresh', async () => {
    const service = createMockAuthService();
    await signInAs(service, 'donor@example.local');
    const fetcher = vi.fn()
      .mockResolvedValueOnce('first result')
      .mockResolvedValueOnce('updated result');
    const view = () => renderWithAuth(
      <SignedIn><Probe query={query} fetcher={fetcher} /></SignedIn>,
      { service },
    );

    const first = view();
    await screen.findByText('first result');
    expect(fetcher).toHaveBeenCalledTimes(1);
    first.unmount();

    view();
    await screen.findByText('first result');
    expect(fetcher).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'refresh' }));
    await waitFor(() => expect(screen.getByText('updated result')).toBeInTheDocument());
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
});
