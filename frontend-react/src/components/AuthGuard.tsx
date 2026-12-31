import type { FC, ReactNode } from 'react';
import { usePermissionStore } from '@/store/permission';

export interface AuthGuardProps {
  perm?: string | string[];
  role?: string | string[];
  fallback?: ReactNode;
  children: ReactNode;
}

export const AuthGuard: FC<AuthGuardProps> = ({
  perm,
  role,
  fallback = null,
  children,
}) => {
  // Subscribe to permission and role arrays so updates re-render guards immediately.
  usePermissionStore((state) => state.permissions);
  usePermissionStore((state) => state.roles);
  const hasPermission = usePermissionStore((state) => state.hasPermission);
  const hasRole = usePermissionStore((state) => state.hasRole);

  const permAllowed = perm === undefined ? true : hasPermission(perm);
  const roleAllowed = role === undefined ? true : hasRole(role);

  return permAllowed && roleAllowed ? <>{children}</> : <>{fallback}</>;
};
