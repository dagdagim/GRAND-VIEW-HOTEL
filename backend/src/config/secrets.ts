const DEVELOPMENT_SECRET = 'super_secret_hotel_pms_key_2026_jwt_token_secure';

if (!process.env.JWT_SECRET && process.env.NODE_ENV === 'production') {
  console.error('[Security] JWT_SECRET is not set. Sign-ins use a publicly known key; set JWT_SECRET now.');
}

export const jwtSecret = (): string => process.env.JWT_SECRET || DEVELOPMENT_SECRET;
