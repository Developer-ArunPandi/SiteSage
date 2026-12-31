import { loginSchema, registerSchema, type AuthUser } from '@sitesage/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Lock, LogOut, Shield, UserCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  EmptyState,
  ErrorState,
  Input,
  Label,
  LoadingState,
  Separator,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/ui';
import { ApiClientError } from '@/lib/api-client';
import {
  fetchAdminUsers,
  fetchCurrentUser,
  loginAccount,
  logoutAccount,
  logoutAllSessions,
  registerAccount,
  updateAdminUserRole,
  updateAdminUserStatus,
} from '@/lib/auth-api';

const CURRENT_USER_KEY = ['auth', 'me'] as const;
const ADMIN_USERS_KEY = ['admin', 'users'] as const;

function getFriendlyError(error: unknown): string {
  if (error instanceof ApiClientError) {
    return error.message;
  }
  if (error instanceof Error) {
    return error.message;
  }
  return 'An unexpected error occurred.';
}

function AdminUsersPanel({ currentUserId }: { currentUserId: string }) {
  const queryClient = useQueryClient();
  const [actionError, setActionError] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ADMIN_USERS_KEY,
    queryFn: () => fetchAdminUsers(1, 20),
    retry: false,
  });

  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: 'USER' | 'ADMIN' }) =>
      updateAdminUserRole(id, role),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ADMIN_USERS_KEY });
    },
    onError: (err) => setActionError(getFriendlyError(err)),
  });

  const statusMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      updateAdminUserStatus(id, isActive),
    onSuccess: () => {
      setActionError(null);
      void queryClient.invalidateQueries({ queryKey: ADMIN_USERS_KEY });
    },
    onError: (err) => setActionError(getFriendlyError(err)),
  });

  if (usersQuery.isPending) {
    return (
      <LoadingState
        title="Loading user directory..."
        description="Fetching accounts from the protected admin API."
      />
    );
  }

  if (usersQuery.isError) {
    return (
      <ErrorState
        title="Unable to load users"
        description={getFriendlyError(usersQuery.error)}
        onRetry={() => void usersQuery.refetch()}
      />
    );
  }

  const users = usersQuery.data?.items ?? [];
  if (users.length === 0) {
    return (
      <EmptyState
        title="No users found"
        description="No registered accounts matched the current directory query."
      />
    );
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <div className="space-y-1">
            <CardTitle className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-primary dark:text-accent" aria-hidden="true" />
              User Directory (ADMIN)
            </CardTitle>
            <CardDescription>
              Live records from <code className="text-xs">GET /api/v1/admin/users</code> (
              {usersQuery.data.pagination.total} total).
            </CardDescription>
          </div>
          <Button variant="outline" size="sm" onClick={() => void usersQuery.refetch()}>
            Refresh
          </Button>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {actionError && (
          <Alert variant="danger">
            <AlertTitle>Admin action failed</AlertTitle>
            <AlertDescription>{actionError}</AlertDescription>
          </Alert>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="py-2 pr-4">User</th>
                <th className="py-2 pr-4">Role</th>
                <th className="py-2 pr-4">Status</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {users.map((entry: AuthUser) => {
                const isSelf = entry.id === currentUserId;
                return (
                  <tr key={entry.id}>
                    <td className="py-3 pr-4">
                      <div className="font-medium text-foreground">{entry.name}</div>
                      <div className="font-mono text-xs text-muted-foreground">{entry.email}</div>
                    </td>
                    <td className="py-3 pr-4">
                      <Badge variant={entry.role === 'ADMIN' ? 'default' : 'outline'}>
                        {entry.role}
                      </Badge>
                    </td>
                    <td className="py-3 pr-4">
                      <Badge variant={entry.isActive ? 'success' : 'danger'}>
                        {entry.isActive ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="py-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isSelf || roleMutation.isPending}
                          onClick={() =>
                            roleMutation.mutate({
                              id: entry.id,
                              role: entry.role === 'ADMIN' ? 'USER' : 'ADMIN',
                            })
                          }
                        >
                          {entry.role === 'ADMIN' ? 'Make USER' : 'Make ADMIN'}
                        </Button>
                        <Button
                          size="sm"
                          variant={entry.isActive ? 'destructive' : 'secondary'}
                          disabled={isSelf || statusMutation.isPending}
                          onClick={() =>
                            statusMutation.mutate({
                              id: entry.id,
                              isActive: !entry.isActive,
                            })
                          }
                        >
                          {entry.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </CardContent>
    </Card>
  );
}

export function AuthSection() {
  const queryClient = useQueryClient();
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const sessionQuery = useQuery({
    queryKey: CURRENT_USER_KEY,
    queryFn: fetchCurrentUser,
    retry: false,
  });

  const loginMutation = useMutation({
    mutationFn: loginAccount,
    onSuccess: (data) => {
      setFormError(null);
      setFormSuccess(`Signed in as ${data.user.email}.`);
      setLoginPassword('');
      queryClient.setQueryData(CURRENT_USER_KEY, data);
    },
    onError: (err) => {
      setFormSuccess(null);
      setFormError(getFriendlyError(err));
    },
  });

  const registerMutation = useMutation({
    mutationFn: registerAccount,
    onSuccess: (data) => {
      setFormError(null);
      setFormSuccess(`Account created for ${data.user.email}.`);
      setRegPassword('');
      queryClient.setQueryData(CURRENT_USER_KEY, data);
    },
    onError: (err) => {
      setFormSuccess(null);
      setFormError(getFriendlyError(err));
    },
  });

  const logoutMutation = useMutation({
    mutationFn: logoutAccount,
    onSuccess: () => {
      setFormError(null);
      setFormSuccess('You have been signed out.');
      queryClient.setQueryData(CURRENT_USER_KEY, null);
      queryClient.removeQueries({ queryKey: ADMIN_USERS_KEY });
    },
    onError: (err) => setFormError(getFriendlyError(err)),
  });

  const logoutAllMutation = useMutation({
    mutationFn: logoutAllSessions,
    onSuccess: () => {
      setFormError(null);
      setFormSuccess('All active sessions have been revoked.');
      queryClient.setQueryData(CURRENT_USER_KEY, null);
      queryClient.removeQueries({ queryKey: ADMIN_USERS_KEY });
    },
    onError: (err) => setFormError(getFriendlyError(err)),
  });

  const handleLogin = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    const parsed = loginSchema.safeParse({ email: loginEmail, password: loginPassword });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Invalid sign-in details.');
      return;
    }
    loginMutation.mutate(parsed.data);
  };

  const handleRegister = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    setFormSuccess(null);
    const parsed = registerSchema.safeParse({
      name: regName,
      email: regEmail,
      password: regPassword,
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Invalid registration details.');
      return;
    }
    registerMutation.mutate(parsed.data);
  };

  const currentUser = sessionQuery.data?.user ?? null;
  const isUnauthenticatedError =
    sessionQuery.error instanceof ApiClientError && sessionQuery.error.status === 401;

  return (
    <section id="auth" className="mt-12 scroll-mt-24 space-y-5">
      <Separator className="mb-10" />
      <div className="flex items-center gap-2.5">
        <Lock className="h-5 w-5 text-primary dark:text-accent" aria-hidden="true" />
        <h2 className="text-xl font-semibold tracking-tight">Authentication &amp; RBAC</h2>
      </div>

      {sessionQuery.isPending && (
        <LoadingState
          title="Checking session..."
          description="Verifying your HttpOnly authentication cookies with the API."
        />
      )}

      {sessionQuery.isError && !isUnauthenticatedError && (
        <ErrorState
          title="Session service unavailable"
          description={getFriendlyError(sessionQuery.error)}
          onRetry={() => void sessionQuery.refetch()}
        />
      )}

      {formSuccess && (
        <Alert variant="success">
          <AlertTitle>Success</AlertTitle>
          <AlertDescription>{formSuccess}</AlertDescription>
        </Alert>
      )}

      {formError && (
        <Alert variant="danger">
          <AlertTitle>Authentication error</AlertTitle>
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}

      {!sessionQuery.isPending && currentUser && (
        <div className="space-y-4">
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="space-y-1">
                  <CardTitle className="flex items-center gap-2">
                    <UserCheck className="h-5 w-5 text-success" aria-hidden="true" />
                    {currentUser.name}
                  </CardTitle>
                  <CardDescription className="font-mono text-xs">
                    {currentUser.email}
                  </CardDescription>
                </div>
                <Badge variant={currentUser.role === 'ADMIN' ? 'default' : 'outline'}>
                  {currentUser.role}
                </Badge>
              </div>
            </CardHeader>
            <CardFooter className="flex-wrap">
              <Button
                variant="outline"
                isLoading={logoutMutation.isPending}
                onClick={() => logoutMutation.mutate()}
              >
                <LogOut className="h-4 w-4" aria-hidden="true" />
                Sign out
              </Button>
              <Button
                variant="secondary"
                isLoading={logoutAllMutation.isPending}
                onClick={() => logoutAllMutation.mutate()}
              >
                Sign out all devices
              </Button>
            </CardFooter>
          </Card>

          {currentUser.role === 'ADMIN' ? (
            <AdminUsersPanel currentUserId={currentUser.id} />
          ) : (
            <Alert variant="info">
              <AlertTitle>Standard USER session</AlertTitle>
              <AlertDescription>
                Administrative user management requires the <code>ADMIN</code> role and is enforced
                server-side.
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}

      {!sessionQuery.isPending &&
        !currentUser &&
        (!sessionQuery.isError || isUnauthenticatedError) && (
          <Card className="max-w-lg">
            <CardHeader>
              <CardTitle>Account Access</CardTitle>
              <CardDescription>
                Secured with bcrypt password hashing and HttpOnly rotating JWT refresh cookies.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Tabs
                defaultValue="login"
                onValueChange={() => {
                  setFormError(null);
                  setFormSuccess(null);
                }}
              >
                <TabsList className="w-full grid grid-cols-2">
                  <TabsTrigger value="login">Sign in</TabsTrigger>
                  <TabsTrigger value="register">Create account</TabsTrigger>
                </TabsList>

                <TabsContent value="login">
                  <form onSubmit={handleLogin} className="space-y-4" noValidate>
                    <div className="space-y-2">
                      <Label htmlFor="login-email">Email</Label>
                      <Input
                        id="login-email"
                        type="email"
                        autoComplete="email"
                        value={loginEmail}
                        onChange={(e) => setLoginEmail(e.target.value)}
                        placeholder="you@example.com"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="login-password">Password</Label>
                      <Input
                        id="login-password"
                        type="password"
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                      />
                    </div>
                    <Button type="submit" className="w-full" isLoading={loginMutation.isPending}>
                      Sign in
                    </Button>
                  </form>
                </TabsContent>

                <TabsContent value="register">
                  <form onSubmit={handleRegister} className="space-y-4" noValidate>
                    <div className="space-y-2">
                      <Label htmlFor="register-name">Full name</Label>
                      <Input
                        id="register-name"
                        type="text"
                        autoComplete="name"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        placeholder="Alex Developer"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="register-email">Email</Label>
                      <Input
                        id="register-email"
                        type="email"
                        autoComplete="email"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        placeholder="you@example.com"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="register-password">Password</Label>
                      <Input
                        id="register-password"
                        type="password"
                        autoComplete="new-password"
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Min 8 chars, letter & number"
                      />
                    </div>
                    <Button type="submit" className="w-full" isLoading={registerMutation.isPending}>
                      Create account
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        )}
    </section>
  );
}
