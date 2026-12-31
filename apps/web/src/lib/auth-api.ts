import type {
  AuthSessionResponse,
  AuthUser,
  LoginInput,
  PaginatedResponse,
  RegisterInput,
  UserRole,
} from '@sitesage/shared';
import { apiRequest } from './api-client';

export function fetchCurrentUser(): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/auth/me', { method: 'GET' });
}

export function registerAccount(input: RegisterInput): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
    skipAuthRefresh: true,
  });
}

export function loginAccount(input: LoginInput): Promise<AuthSessionResponse> {
  return apiRequest<AuthSessionResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
    skipAuthRefresh: true,
  });
}

export function logoutAccount(): Promise<{ loggedOut: boolean }> {
  return apiRequest<{ loggedOut: boolean }>('/auth/logout', {
    method: 'POST',
    skipAuthRefresh: true,
  });
}

export function logoutAllSessions(): Promise<{ loggedOutAll: boolean }> {
  return apiRequest<{ loggedOutAll: boolean }>('/auth/logout-all', {
    method: 'POST',
  });
}

export function fetchAdminUsers(page = 1, limit = 10): Promise<PaginatedResponse<AuthUser>> {
  return apiRequest<PaginatedResponse<AuthUser>>(`/admin/users?page=${page}&limit=${limit}`, {
    method: 'GET',
  });
}

export function updateAdminUserRole(
  userId: string,
  role: UserRole,
): Promise<{ user: AuthUser }> {
  return apiRequest<{ user: AuthUser }>(`/admin/users/${userId}/role`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export function updateAdminUserStatus(
  userId: string,
  isActive: boolean,
): Promise<{ user: AuthUser }> {
  return apiRequest<{ user: AuthUser }>(`/admin/users/${userId}/status`, {
    method: 'PATCH',
    body: JSON.stringify({ isActive }),
  });
}
