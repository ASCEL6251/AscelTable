import { api } from './api';
import type { DeviceSession, StaffRole } from '../lib/types';

export interface StaffLogin { id: string; kind: 'restaurant' | 'staff'; staff_id: string | null; email: string; enabled: boolean; locked: boolean; last_login_at: string | null; updated_at: string }
export interface StaffLoginResult { device: DeviceSession; staff: { id: string; name: string; role: StaffRole; color: string; token: string; expires_at: string } | null }

/** The owner keeps a server copy of each PIN (as a keyed hash) so the server can confirm who is signing in. */
export const setServerPin = (restaurantId: string, staffId: string, pin: string) =>
  api(`/restaurants/${restaurantId}/staff/${staffId}/pin`, { method: 'POST', auth: 'clerk', body: { pin } });

export const listLogins = (restaurantId: string) => api<{ logins: StaffLogin[]; pins?: string[] }>(`/restaurants/${restaurantId}/logins`, { auth: 'clerk' });

export const saveLogin = (restaurantId: string, input: { kind: 'restaurant' | 'staff'; staff_id?: string; email: string; password?: string; enabled: boolean }) =>
  api<{ id: string }>(`/restaurants/${restaurantId}/logins`, { method: 'PUT', auth: 'clerk', body: input });

export const deleteLogin = (restaurantId: string, id: string) => api(`/restaurants/${restaurantId}/logins/${id}`, { method: 'DELETE', auth: 'clerk' });

export const staffLogin = (email: string, password: string, remember = false) =>
  api<StaffLoginResult>('/staff-login', { method: 'POST', auth: 'none', body: { email, password, remember } });
