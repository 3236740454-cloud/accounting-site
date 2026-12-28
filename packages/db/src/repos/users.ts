import type { SqlExecutor } from '../executor';
import { SQL } from '../sql';
import type { UserListRow, UserRow } from '../types';

export async function findUserByEmail(db: SqlExecutor, email: string): Promise<UserRow | null> {
  const rows = await db.query<UserRow>(SQL.usersByEmail, [email]);
  return rows[0] ?? null;
}

export async function findUserById(db: SqlExecutor, id: string): Promise<UserRow | null> {
  const rows = await db.query<UserRow>(SQL.usersById, [id]);
  return rows[0] ?? null;
}

export async function insertUser(
  db: SqlExecutor,
  input: { email: string; displayName: string; passwordHash: string; settings: unknown; now: string },
): Promise<UserRow> {
  const rows = await db.query<UserRow>(SQL.usersInsert, [
    input.email,
    input.displayName,
    input.passwordHash,
    JSON.stringify(input.settings),
    input.now,
  ]);
  return rows[0];
}

export async function updateUserSettings(
  db: SqlExecutor,
  input: { userId: string; settings: unknown; now: string },
): Promise<UserRow | null> {
  const rows = await db.query<UserRow>(SQL.usersUpdateSettings, [
    input.userId,
    JSON.stringify(input.settings),
    input.now,
  ]);
  return rows[0] ?? null;
}

export async function listUsers(db: SqlExecutor): Promise<UserListRow[]> {
  return db.query<UserListRow>(SQL.usersList, []);
}
