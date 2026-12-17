/**
 * useFeatureFlag — checks whether ONE bespoke, per-tenant customization
 * flag is on for the logged-in user's own tenant. See
 * server/src/utils/featureFlags.js for the full rationale.
 *
 * Deliberately fail-CLOSED (false) while loading or on any error — the
 * opposite of useModules.js's fail-open default. That hook defaults to
 * "everything enabled" so a failed request never locks someone out of
 * their whole ERP; a feature flag is the opposite case; an unknown state
 * must never accidentally turn an experimental, tenant-specific
 * customization on for everyone.
 */
import { useQuery } from '@tanstack/react-query';
import { featureFlagsApi } from '../api/modules';
import { useAuthStore } from '../store/authStore';

export const useFeatureFlag = (flagKey) => {
  const { isAuthenticated } = useAuthStore();

  const { data, isLoading } = useQuery({
    queryKey: ['feature-flag', flagKey],
    queryFn: () => featureFlagsApi.check(flagKey).then((r) => r.data.data),
    enabled: isAuthenticated && !!flagKey,
    staleTime: 5 * 60 * 1000,
    retry: false,
  });

  return { enabled: !!data?.enabled, isLoading };
};
