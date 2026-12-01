import { NextResponse } from 'next/server';
import {
  canAccessPortal,
  canEditAllPortal,
  canLookupGenbaInPortal,
  canManagePortal,
  canUserAccessOfficeSchedule,
  canUserEditAllOfficeEvents,
  canUserManageOfficePortal,
  getCurrentUser,
  isSuperAdmin,
  SessionUser,
} from '@/lib/auth';
import {
  ensureModularRbacMigrated,
  ensureOfficeScheduleInitialized,
} from '@/lib/seed-init';

export async function requireOfficeAccess(): Promise<
  | { user: SessionUser; errorResponse: null }
  | { user: null; errorResponse: NextResponse }
> {
  await ensureOfficeScheduleInitialized();
  await ensureModularRbacMigrated();
  const user = await getCurrentUser();
  if (!user) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: 'ログインセッションの有効期限が切れました。再度ログインしてください。' },
        { status: 401 }
      ),
    };
  }
  if (!canAccessPortal(user)) {
    return {
      user: null,
      errorResponse: NextResponse.json(
        { error: '社内ポータルへのアクセス権限がありません。' },
        { status: 403 }
      ),
    };
  }
  return { user, errorResponse: null };
}

export {
  canAccessPortal,
  canEditAllPortal,
  canManagePortal,
  canLookupGenbaInPortal,
  canUserAccessOfficeSchedule,
  canUserEditAllOfficeEvents,
  canUserManageOfficePortal,
  isSuperAdmin,
};
