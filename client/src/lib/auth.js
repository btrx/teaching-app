import { useQuery } from '@tanstack/react-query';
import { api } from './api.js';

/** The logged-in user, or null when signed out. */
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    queryFn: async () => {
      try {
        return (await api('/auth/me')).user;
      } catch (err) {
        if (err.status === 401) return null;
        throw err;
      }
    },
    staleTime: Infinity,
    retry: false,
  });
}

/** Current school year, e.g. "2026/2027" (the year starts in July). */
export function currentAcademicYear(date = new Date()) {
  const y = date.getFullYear();
  return date.getMonth() >= 6 ? `${y}/${y + 1}` : `${y - 1}/${y}`;
}
