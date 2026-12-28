import { z } from 'zod';
import { IsoDateTimeSchema } from './common';
import { SettingsSchema } from './settings';

export const UserDTOSchema = z.object({
  id: z.string().min(1),
  email: z.string().email(),
  displayName: z.string().min(1),
  createdAt: IsoDateTimeSchema,
  settings: SettingsSchema,
});
export type UserDTO = z.infer<typeof UserDTOSchema>;

export const RegisterRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  displayName: z.string().min(1).max(40),
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const LoginRequestSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const AuthResponseSchema = z.object({ user: UserDTOSchema });
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const MeResponseSchema = z.object({
  user: UserDTOSchema,
  settings: SettingsSchema,
});
export type MeResponse = z.infer<typeof MeResponseSchema>;
