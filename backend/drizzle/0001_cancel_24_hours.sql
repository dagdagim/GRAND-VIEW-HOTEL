ALTER TABLE "room_types" ALTER COLUMN "cancellation_policy" SET DEFAULT 'Free cancellation up to 24 hours before check-in';--> statement-breakpoint
-- The hotel's rule is now 24 hours. Rows that the hotel has worded itself stay as they are.
UPDATE "room_types" SET "cancellation_policy" = 'Free cancellation up to 24 hours before check-in'
WHERE "cancellation_policy" IN ('Free cancellation up to 48 hours before check-in', 'Free cancellation up to 48 hours prior', 'Free cancellation up to 24 hours prior', 'Free cancellation up to 7 days prior');--> statement-breakpoint
UPDATE "hotel_settings" SET "operational" = jsonb_set("operational", '{cancellationPolicy}', '"Free cancellation up to 24 hours before check-in. Later cancellations and no-shows pay for 1 night."')
WHERE "operational"->>'cancellationPolicy' = 'Free cancellation up to 48 hours prior to arrival date. Late cancellations or no-shows incur 1 night room charge.';--> statement-breakpoint
UPDATE "hotel_settings" SET "cancellation" = jsonb_set("cancellation", '{freeHours}', '24') WHERE "cancellation"->>'freeHours' = '48';
