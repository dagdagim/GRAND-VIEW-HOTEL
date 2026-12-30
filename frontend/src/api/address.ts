/** Where the API is. Also used while building, so the page can ask for the rooms before its scripts have arrived. */
export const apiAddress = (configured: string | undefined, production: boolean) =>
  configured && !configured.includes('your-hotel-backend') ? configured : production ? 'https://grand-view-hotel-backend.vercel.app/api' : '/api';
