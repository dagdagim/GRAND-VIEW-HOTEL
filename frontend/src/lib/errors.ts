/** The most useful message in a failed API call. */
export const errorMessage = (err: any, fallback: string): string => {
  if (err?.code === 'ERR_NETWORK') return 'Cannot reach the hotel server. Check your connection and try again.';
  const data = err?.response?.data;
  return data?.error || data?.message || fallback;
};
