CREATE TYPE "public"."booking_payment_method" AS ENUM('CASH', 'CREDIT_CARD', 'CHAPA', 'TELEBIRR', 'BANK_TRANSFER', 'PAY_AT_HOTEL');--> statement-breakpoint
CREATE TYPE "public"."booking_source" AS ENUM('WEBSITE', 'WALK_IN', 'PHONE', 'EMAIL', 'TRAVEL_AGENT', 'CORPORATE', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."charge_category" AS ENUM('ROOM_CHARGE', 'RESTAURANT', 'ROOM_SERVICE', 'MINIBAR', 'LAUNDRY', 'SPA', 'TRANSPORT', 'CANCELLATION_FEE', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."clean_status" AS ENUM('CLEAN', 'DIRTY', 'INSPECTED');--> statement-breakpoint
CREATE TYPE "public"."cleaning_stage" AS ENUM('DIRTY', 'ASSIGNED', 'CLEANING', 'INSPECTED', 'READY');--> statement-breakpoint
CREATE TYPE "public"."cleaning_type" AS ENUM('DEPARTURE_CLEAN', 'STAYOVER_CLEAN', 'TOUCH_UP', 'DEEP_CLEAN', 'TURNDOWN');--> statement-breakpoint
CREATE TYPE "public"."folio_status" AS ENUM('OPEN', 'CLOSED', 'SETTLED');--> statement-breakpoint
CREATE TYPE "public"."id_type" AS ENUM('PASSPORT', 'NATIONAL_ID', 'DRIVERS_LICENSE');--> statement-breakpoint
CREATE TYPE "public"."notification_type" AS ENUM('NEW_ONLINE_BOOKING', 'PAYMENT_RECEIVED', 'BOOKING_CANCELLED', 'UPCOMING_ARRIVAL', 'UPCOMING_DEPARTURE', 'ROOM_READY', 'MAINTENANCE_ALERT', 'ROOM_CHARGED', 'GUEST_DAY_FINISHED', 'GUEST_MESSAGE');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('NEW', 'PREPARING', 'READY', 'SERVED', 'PAID', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."order_type" AS ENUM('DINE_IN', 'ROOM_SERVICE', 'TAKEAWAY');--> statement-breakpoint
CREATE TYPE "public"."payment_provider" AS ENUM('CASH', 'CREDIT_CARD', 'CHAPA', 'TELEBIRR', 'BANK_TRANSFER', 'STRIPE');--> statement-breakpoint
CREATE TYPE "public"."payment_state" AS ENUM('PENDING', 'PARTIAL', 'PAID', 'FAILED', 'REFUNDED');--> statement-breakpoint
CREATE TYPE "public"."payment_status" AS ENUM('PENDING', 'PROCESSING', 'PAID', 'FAILED', 'CANCELLED', 'REFUNDED');--> statement-breakpoint
CREATE TYPE "public"."priority" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'URGENT');--> statement-breakpoint
CREATE TYPE "public"."repair_category" AS ENUM('PLUMBING', 'ELECTRICAL', 'HVAC', 'FURNITURE', 'KEY_LOCK', 'ELECTRONICS', 'STRUCTURAL', 'OTHER');--> statement-breakpoint
CREATE TYPE "public"."repair_priority" AS ENUM('LOW', 'MEDIUM', 'HIGH', 'CRITICAL');--> statement-breakpoint
CREATE TYPE "public"."repair_status" AS ENUM('OPEN', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."request_category" AS ENUM('HOUSEKEEPING', 'MAINTENANCE', 'CONCIERGE', 'EXPRESS_CHECKOUT', 'AMENITIES', 'DAY_FINISHED');--> statement-breakpoint
CREATE TYPE "public"."request_status" AS ENUM('PENDING', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."reservation_status" AS ENUM('PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT', 'CANCELLED', 'NO_SHOW');--> statement-breakpoint
CREATE TYPE "public"."room_category" AS ENUM('Single', 'Double', 'Twin', 'Deluxe', 'Suite', 'Family', 'Presidential');--> statement-breakpoint
CREATE TYPE "public"."room_status" AS ENUM('AVAILABLE', 'OCCUPIED', 'RESERVED', 'CLEANING', 'DIRTY', 'MAINTENANCE', 'OUT_OF_SERVICE');--> statement-breakpoint
CREATE TYPE "public"."shift_status" AS ENUM('OPEN', 'CLOSED');--> statement-breakpoint
CREATE TYPE "public"."stay_status" AS ENUM('IN_HOUSE', 'CHECKED_OUT');--> statement-breakpoint
CREATE TYPE "public"."table_status" AS ENUM('AVAILABLE', 'OCCUPIED', 'RESERVED');--> statement-breakpoint
CREATE TYPE "public"."user_role" AS ENUM('SUPER_ADMIN', 'HOTEL_MANAGER', 'RECEPTIONIST', 'ACCOUNTANT', 'HOUSEKEEPER', 'HOUSEKEEPING', 'MAINTENANCE', 'RESTAURANT_STAFF');--> statement-breakpoint
CREATE TYPE "public"."vip_level" AS ENUM('STANDARD', 'SILVER', 'GOLD', 'PLATINUM');--> statement-breakpoint
CREATE TABLE "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text,
	"user_name" text NOT NULL,
	"action" text NOT NULL,
	"resource" text NOT NULL,
	"resource_id" text,
	"details" text,
	"ip_address" text,
	"created_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cashier_shifts" (
	"id" text PRIMARY KEY NOT NULL,
	"staff_id" text NOT NULL,
	"staff_name" text NOT NULL,
	"status" "shift_status" DEFAULT 'OPEN' NOT NULL,
	"opened_at" timestamp (3) with time zone NOT NULL,
	"opening_cash" numeric(12, 2) NOT NULL,
	"closed_at" timestamp (3) with time zone,
	"closed_by_id" text,
	"closed_by_name" text,
	"counted_cash" numeric(12, 2),
	"expected_cash" numeric(12, 2),
	"difference" numeric(12, 2),
	"notes" text,
	"totals" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "cashier_shifts_cash_not_negative" CHECK (opening_cash >= 0)
);
--> statement-breakpoint
CREATE TABLE "folio_items" (
	"id" text PRIMARY KEY NOT NULL,
	"folio_id" text NOT NULL,
	"line" serial NOT NULL,
	"date" timestamp (3) with time zone NOT NULL,
	"category" charge_category NOT NULL,
	"description" text NOT NULL,
	"quantity" numeric(10, 2) DEFAULT 1 NOT NULL,
	"unit_price" numeric(12, 2) NOT NULL,
	"subtotal" numeric(12, 2) NOT NULL,
	"tax" numeric(12, 2) DEFAULT 0 NOT NULL,
	"service_charge" numeric(12, 2) DEFAULT 0 NOT NULL,
	"total" numeric(12, 2) NOT NULL,
	"reference_id" text,
	"posted_by_id" text
);
--> statement-breakpoint
CREATE TABLE "folios" (
	"id" text PRIMARY KEY NOT NULL,
	"folio_number" text NOT NULL,
	"reservation_id" text NOT NULL,
	"guest_id" text NOT NULL,
	"room_id" text,
	"subtotal" numeric(12, 2) DEFAULT 0 NOT NULL,
	"tax_total" numeric(12, 2) DEFAULT 0 NOT NULL,
	"service_charge_total" numeric(12, 2) DEFAULT 0 NOT NULL,
	"discount_total" numeric(12, 2) DEFAULT 0 NOT NULL,
	"grand_total" numeric(12, 2) DEFAULT 0 NOT NULL,
	"paid_total" numeric(12, 2) DEFAULT 0 NOT NULL,
	"balance" numeric(12, 2) DEFAULT 0 NOT NULL,
	"status" "folio_status" DEFAULT 'OPEN' NOT NULL,
	"closed_at" timestamp (3) with time zone,
	"recalculated_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "folios_folioNumber_unique" UNIQUE("folio_number"),
	CONSTRAINT "folios_reservationId_unique" UNIQUE("reservation_id")
);
--> statement-breakpoint
CREATE TABLE "guest_service_requests" (
	"id" text PRIMARY KEY NOT NULL,
	"request_number" text NOT NULL,
	"stay_id" text NOT NULL,
	"room_id" text NOT NULL,
	"room_number" text NOT NULL,
	"guest_id" text NOT NULL,
	"guest_name" text NOT NULL,
	"category" "request_category" NOT NULL,
	"item" text NOT NULL,
	"priority" "priority" DEFAULT 'MEDIUM' NOT NULL,
	"status" "request_status" DEFAULT 'PENDING' NOT NULL,
	"special_instructions" text,
	"housekeeping_task_id" text,
	"assigned_staff_id" text,
	"assigned_staff_name" text,
	"completed_at" timestamp (3) with time zone,
	"completed_by_id" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "guest_service_requests_requestNumber_unique" UNIQUE("request_number")
);
--> statement-breakpoint
CREATE TABLE "guests" (
	"id" text PRIMARY KEY NOT NULL,
	"first_name" text NOT NULL,
	"last_name" text NOT NULL,
	"full_name" text GENERATED ALWAYS AS (first_name || ' ' || last_name) STORED NOT NULL,
	"email" text NOT NULL,
	"phone" text NOT NULL,
	"secondary_phone" text,
	"nationality" text DEFAULT 'Ethiopian' NOT NULL,
	"id_type" "id_type" DEFAULT 'PASSPORT' NOT NULL,
	"id_number" text DEFAULT 'PENDING-REG' NOT NULL,
	"address" jsonb,
	"vip_level" "vip_level" DEFAULT 'STANDARD' NOT NULL,
	"preferences" jsonb,
	"notes" text,
	"total_stays" integer DEFAULT 0 NOT NULL,
	"total_spend" numeric(12, 2) DEFAULT 0 NOT NULL,
	"last_stay_date" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hotel_settings" (
	"id" text PRIMARY KEY NOT NULL,
	"hotel_name" text NOT NULL,
	"legal_name" text,
	"tagline" text NOT NULL,
	"description" text NOT NULL,
	"logo" text,
	"address" jsonb NOT NULL,
	"contact" jsonb NOT NULL,
	"operational" jsonb NOT NULL,
	"cancellation" jsonb NOT NULL,
	"finance" jsonb NOT NULL,
	"wifi_ssid" text NOT NULL,
	"wifi_password" text NOT NULL,
	"features" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "housekeeping_tasks" (
	"id" text PRIMARY KEY NOT NULL,
	"task_number" text NOT NULL,
	"room_id" text NOT NULL,
	"task_type" "cleaning_type" DEFAULT 'DEPARTURE_CLEAN' NOT NULL,
	"priority" "priority" DEFAULT 'MEDIUM' NOT NULL,
	"stage" "cleaning_stage" DEFAULT 'DIRTY' NOT NULL,
	"assigned_staff_id" text,
	"inspected_by_id" text,
	"guest_service_request_id" text,
	"notes" text,
	"started_at" timestamp (3) with time zone,
	"completed_at" timestamp (3) with time zone,
	"inspected_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "housekeeping_tasks_taskNumber_unique" UNIQUE("task_number")
);
--> statement-breakpoint
CREATE TABLE "maintenance_tickets" (
	"id" text PRIMARY KEY NOT NULL,
	"ticket_number" text NOT NULL,
	"room_id" text,
	"facility_area" text,
	"issue_title" text NOT NULL,
	"description" text NOT NULL,
	"category" "repair_category" DEFAULT 'PLUMBING' NOT NULL,
	"priority" "repair_priority" DEFAULT 'MEDIUM' NOT NULL,
	"status" "repair_status" DEFAULT 'OPEN' NOT NULL,
	"block_room_from_booking" boolean DEFAULT false NOT NULL,
	"reported_by_id" text,
	"reported_by_name" text,
	"assigned_to_id" text,
	"guest_service_request_id" text,
	"resolution_notes" text,
	"cost" numeric(12, 2) DEFAULT 0 NOT NULL,
	"resolved_at" timestamp (3) with time zone,
	"closed_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "maintenance_tickets_ticketNumber_unique" UNIQUE("ticket_number")
);
--> statement-breakpoint
CREATE TABLE "menu_items" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"category_id" text NOT NULL,
	"description" text NOT NULL,
	"price" numeric(12, 2) NOT NULL,
	"is_available" boolean DEFAULT true NOT NULL,
	"preparation_time_minutes" integer DEFAULT 15 NOT NULL,
	"dietary_tags" text[] DEFAULT '{}'::text[] NOT NULL,
	"image" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "menu_items_price_not_negative" CHECK (price >= 0)
);
--> statement-breakpoint
CREATE TABLE "night_audits" (
	"id" text PRIMARY KEY NOT NULL,
	"day" date NOT NULL,
	"closed_at" timestamp (3) with time zone NOT NULL,
	"closed_by_id" text,
	"closed_by_name" text NOT NULL,
	"notes" text,
	"figures" jsonb NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "night_audits_day_unique" UNIQUE("day")
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"message" text NOT NULL,
	"type" "notification_type" NOT NULL,
	"reference_id" text,
	"reference_model" text,
	"target_roles" text[] NOT NULL,
	"is_read" boolean DEFAULT false NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "order_items" (
	"id" text PRIMARY KEY NOT NULL,
	"order_id" text NOT NULL,
	"line" serial NOT NULL,
	"menu_item_id" text NOT NULL,
	"name" text NOT NULL,
	"quantity" integer NOT NULL,
	"unit_price" numeric(12, 2) NOT NULL,
	"subtotal" numeric(12, 2) NOT NULL,
	"special_instructions" text,
	"preparation_time_minutes" integer DEFAULT 15 NOT NULL,
	CONSTRAINT "order_items_quantity_positive" CHECK (quantity >= 1)
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" text PRIMARY KEY NOT NULL,
	"transaction_id" text NOT NULL,
	"folio_id" text NOT NULL,
	"reservation_id" text NOT NULL,
	"guest_id" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"currency" text DEFAULT 'ETB' NOT NULL,
	"payment_method" "payment_provider" NOT NULL,
	"status" "payment_status" DEFAULT 'PENDING' NOT NULL,
	"provider_reference" text,
	"notes" text,
	"processed_by_id" text,
	"paid_at" timestamp (3) with time zone,
	"refunded_at" timestamp (3) with time zone,
	"refund_amount" numeric(12, 2) DEFAULT 0 NOT NULL,
	"refund_reason" text,
	"metadata" jsonb,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "payments_transactionId_unique" UNIQUE("transaction_id"),
	CONSTRAINT "payments_amount_not_negative" CHECK (amount >= 0),
	CONSTRAINT "payments_refund_within_amount" CHECK (refund_amount >= 0 and refund_amount <= amount)
);
--> statement-breakpoint
CREATE TABLE "refunds" (
	"id" text PRIMARY KEY NOT NULL,
	"payment_id" text NOT NULL,
	"folio_id" text NOT NULL,
	"reservation_id" text NOT NULL,
	"guest_id" text NOT NULL,
	"amount" numeric(12, 2) NOT NULL,
	"method" "payment_provider" NOT NULL,
	"reason" text NOT NULL,
	"reference" text,
	"processed_by_id" text,
	"refunded_at" timestamp (3) with time zone NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "refunds_amount_not_negative" CHECK (amount >= 0)
);
--> statement-breakpoint
CREATE TABLE "reservations" (
	"id" text PRIMARY KEY NOT NULL,
	"booking_number" text NOT NULL,
	"source" "booking_source" DEFAULT 'WEBSITE' NOT NULL,
	"guest_id" text NOT NULL,
	"room_type_id" text NOT NULL,
	"assigned_room_id" text,
	"check_in_date" date NOT NULL,
	"check_out_date" date NOT NULL,
	"nights" integer NOT NULL,
	"adults" integer DEFAULT 1 NOT NULL,
	"children" integer DEFAULT 0 NOT NULL,
	"status" "reservation_status" DEFAULT 'CONFIRMED' NOT NULL,
	"payment_status" "payment_state" DEFAULT 'PENDING' NOT NULL,
	"payment_method" "booking_payment_method" DEFAULT 'PAY_AT_HOTEL' NOT NULL,
	"pricing" jsonb NOT NULL,
	"special_requests" text,
	"arrival_time" text DEFAULT '14:00',
	"promo_code" text,
	"payment_gateway_reference" text,
	"cancellation_reason" text,
	"cancelled_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "reservations_bookingNumber_unique" UNIQUE("booking_number"),
	CONSTRAINT "reservations_leave_after_arrival" CHECK (check_out_date > check_in_date)
);
--> statement-breakpoint
CREATE TABLE "restaurant_categories" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"display_order" integer DEFAULT 0 NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "restaurant_categories_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "restaurant_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"order_number" text NOT NULL,
	"table_id" text,
	"order_type" "order_type" DEFAULT 'DINE_IN' NOT NULL,
	"subtotal" numeric(12, 2) DEFAULT 0 NOT NULL,
	"tax" numeric(12, 2) DEFAULT 0 NOT NULL,
	"service_charge" numeric(12, 2) DEFAULT 0 NOT NULL,
	"total" numeric(12, 2) DEFAULT 0 NOT NULL,
	"status" "order_status" DEFAULT 'NEW' NOT NULL,
	"charged_to_room" boolean DEFAULT false NOT NULL,
	"room_id" text,
	"stay_id" text,
	"guest_id" text,
	"folio_id" text,
	"payment_method" text,
	"server_staff_id" text,
	"notes" text,
	"paid_at" timestamp (3) with time zone,
	"paid_to_id" text,
	"estimated_ready_minutes" integer DEFAULT 20,
	"estimated_ready_at" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "restaurant_orders_orderNumber_unique" UNIQUE("order_number")
);
--> statement-breakpoint
CREATE TABLE "restaurant_tables" (
	"id" text PRIMARY KEY NOT NULL,
	"table_number" text NOT NULL,
	"capacity" integer DEFAULT 4 NOT NULL,
	"status" "table_status" DEFAULT 'AVAILABLE' NOT NULL,
	"current_order_id" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "restaurant_tables_tableNumber_unique" UNIQUE("table_number")
);
--> statement-breakpoint
CREATE TABLE "room_types" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"category" "room_category" NOT NULL,
	"description" text NOT NULL,
	"short_description" text NOT NULL,
	"base_price" numeric(12, 2) NOT NULL,
	"max_adults" integer DEFAULT 2 NOT NULL,
	"max_children" integer DEFAULT 1 NOT NULL,
	"max_occupancy" integer DEFAULT 2 NOT NULL,
	"bed_type" text NOT NULL,
	"size_square_meters" integer NOT NULL,
	"amenities" text[] DEFAULT '{}'::text[] NOT NULL,
	"features" text[] DEFAULT '{}'::text[] NOT NULL,
	"meal_plan" text DEFAULT 'Breakfast Included' NOT NULL,
	"cancellation_policy" text DEFAULT 'Free cancellation up to 48 hours before check-in' NOT NULL,
	"images" text[] DEFAULT '{}'::text[] NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"display_order" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "room_types_code_unique" UNIQUE("code"),
	CONSTRAINT "room_types_price_not_negative" CHECK (base_price >= 0)
);
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" text PRIMARY KEY NOT NULL,
	"room_number" text NOT NULL,
	"floor" integer NOT NULL,
	"room_type_id" text NOT NULL,
	"status" "room_status" DEFAULT 'AVAILABLE' NOT NULL,
	"clean_status" "clean_status" DEFAULT 'CLEAN' NOT NULL,
	"current_stay_id" text,
	"current_reservation_id" text,
	"key_card_code" text,
	"is_smoking" boolean DEFAULT false NOT NULL,
	"connecting_room" text,
	"notes" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "rooms_roomNumber_unique" UNIQUE("room_number")
);
--> statement-breakpoint
CREATE TABLE "stay_rooms" (
	"id" text PRIMARY KEY NOT NULL,
	"stay_id" text NOT NULL,
	"room_id" text NOT NULL,
	"from" timestamp (3) with time zone NOT NULL,
	"to" timestamp (3) with time zone,
	"reason" text,
	"changed_by_id" text
);
--> statement-breakpoint
CREATE TABLE "stays" (
	"id" text PRIMARY KEY NOT NULL,
	"reservation_id" text NOT NULL,
	"guest_id" text NOT NULL,
	"room_id" text NOT NULL,
	"room_type_id" text NOT NULL,
	"check_in_time" timestamp (3) with time zone NOT NULL,
	"scheduled_check_out" date NOT NULL,
	"actual_check_out_time" timestamp (3) with time zone,
	"key_cards_issued" integer DEFAULT 1 NOT NULL,
	"status" "stay_status" DEFAULT 'IN_HOUSE' NOT NULL,
	"guest_access_code" text,
	"guest_access_code_expires_at" timestamp (3) with time zone,
	"do_not_disturb" boolean DEFAULT false NOT NULL,
	"day_finished" boolean DEFAULT false NOT NULL,
	"day_finished_at" timestamp (3) with time zone,
	"wake_up_call_time" text,
	"turndown_requested" boolean DEFAULT false NOT NULL,
	"breakfast_preference" text,
	"day_finished_notes" text,
	"notes" text,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "stays_reservationId_unique" UNIQUE("reservation_id")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"password" text NOT NULL,
	"role" "user_role" DEFAULT 'RECEPTIONIST' NOT NULL,
	"phone" text,
	"avatar" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"last_login" timestamp (3) with time zone,
	"created_at" timestamp (3) with time zone NOT NULL,
	"updated_at" timestamp (3) with time zone NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cashier_shifts" ADD CONSTRAINT "cashier_shifts_staff_id_users_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cashier_shifts" ADD CONSTRAINT "cashier_shifts_closed_by_id_users_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folio_items" ADD CONSTRAINT "folio_items_folio_id_folios_id_fk" FOREIGN KEY ("folio_id") REFERENCES "public"."folios"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folio_items" ADD CONSTRAINT "folio_items_posted_by_id_users_id_fk" FOREIGN KEY ("posted_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folios" ADD CONSTRAINT "folios_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folios" ADD CONSTRAINT "folios_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "folios" ADD CONSTRAINT "folios_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_stay_id_stays_id_fk" FOREIGN KEY ("stay_id") REFERENCES "public"."stays"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_housekeeping_task_id_housekeeping_tasks_id_fk" FOREIGN KEY ("housekeeping_task_id") REFERENCES "public"."housekeeping_tasks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_assigned_staff_id_users_id_fk" FOREIGN KEY ("assigned_staff_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "guest_service_requests" ADD CONSTRAINT "guest_service_requests_completed_by_id_users_id_fk" FOREIGN KEY ("completed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_assigned_staff_id_users_id_fk" FOREIGN KEY ("assigned_staff_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_inspected_by_id_users_id_fk" FOREIGN KEY ("inspected_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "housekeeping_tasks" ADD CONSTRAINT "housekeeping_tasks_guest_service_request_id_guest_service_requests_id_fk" FOREIGN KEY ("guest_service_request_id") REFERENCES "public"."guest_service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_reported_by_id_users_id_fk" FOREIGN KEY ("reported_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_assigned_to_id_users_id_fk" FOREIGN KEY ("assigned_to_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "maintenance_tickets" ADD CONSTRAINT "maintenance_tickets_guest_service_request_id_guest_service_requests_id_fk" FOREIGN KEY ("guest_service_request_id") REFERENCES "public"."guest_service_requests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "menu_items" ADD CONSTRAINT "menu_items_category_id_restaurant_categories_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."restaurant_categories"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "night_audits" ADD CONSTRAINT "night_audits_closed_by_id_users_id_fk" FOREIGN KEY ("closed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_restaurant_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."restaurant_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_menu_item_id_menu_items_id_fk" FOREIGN KEY ("menu_item_id") REFERENCES "public"."menu_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_folio_id_folios_id_fk" FOREIGN KEY ("folio_id") REFERENCES "public"."folios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_processed_by_id_users_id_fk" FOREIGN KEY ("processed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_folio_id_folios_id_fk" FOREIGN KEY ("folio_id") REFERENCES "public"."folios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_processed_by_id_users_id_fk" FOREIGN KEY ("processed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_room_type_id_room_types_id_fk" FOREIGN KEY ("room_type_id") REFERENCES "public"."room_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_assigned_room_id_rooms_id_fk" FOREIGN KEY ("assigned_room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_table_id_restaurant_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "public"."restaurant_tables"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_stay_id_stays_id_fk" FOREIGN KEY ("stay_id") REFERENCES "public"."stays"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_folio_id_folios_id_fk" FOREIGN KEY ("folio_id") REFERENCES "public"."folios"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_server_staff_id_users_id_fk" FOREIGN KEY ("server_staff_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_orders" ADD CONSTRAINT "restaurant_orders_paid_to_id_users_id_fk" FOREIGN KEY ("paid_to_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "restaurant_tables" ADD CONSTRAINT "restaurant_tables_current_order_id_restaurant_orders_id_fk" FOREIGN KEY ("current_order_id") REFERENCES "public"."restaurant_orders"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_room_type_id_room_types_id_fk" FOREIGN KEY ("room_type_id") REFERENCES "public"."room_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_current_stay_id_stays_id_fk" FOREIGN KEY ("current_stay_id") REFERENCES "public"."stays"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_current_reservation_id_reservations_id_fk" FOREIGN KEY ("current_reservation_id") REFERENCES "public"."reservations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_rooms" ADD CONSTRAINT "stay_rooms_stay_id_stays_id_fk" FOREIGN KEY ("stay_id") REFERENCES "public"."stays"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_rooms" ADD CONSTRAINT "stay_rooms_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stay_rooms" ADD CONSTRAINT "stay_rooms_changed_by_id_users_id_fk" FOREIGN KEY ("changed_by_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stays" ADD CONSTRAINT "stays_reservation_id_reservations_id_fk" FOREIGN KEY ("reservation_id") REFERENCES "public"."reservations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stays" ADD CONSTRAINT "stays_guest_id_guests_id_fk" FOREIGN KEY ("guest_id") REFERENCES "public"."guests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stays" ADD CONSTRAINT "stays_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stays" ADD CONSTRAINT "stays_room_type_id_room_types_id_fk" FOREIGN KEY ("room_type_id") REFERENCES "public"."room_types"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_logs_created_at_index" ON "audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "audit_logs_action_index" ON "audit_logs" USING btree ("action");--> statement-breakpoint
CREATE INDEX "audit_logs_resource_index" ON "audit_logs" USING btree ("resource");--> statement-breakpoint
CREATE INDEX "cashier_shifts_opened_at_index" ON "cashier_shifts" USING btree ("opened_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cashier_shifts_one_open_per_staff" ON "cashier_shifts" USING btree ("staff_id") WHERE status = 'OPEN';--> statement-breakpoint
CREATE INDEX "folio_items_folio_id_index" ON "folio_items" USING btree ("folio_id");--> statement-breakpoint
CREATE INDEX "folio_items_date_index" ON "folio_items" USING btree ("date");--> statement-breakpoint
CREATE INDEX "folios_guest_id_index" ON "folios" USING btree ("guest_id");--> statement-breakpoint
CREATE INDEX "folios_status_index" ON "folios" USING btree ("status");--> statement-breakpoint
CREATE INDEX "folios_created_at_index" ON "folios" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "guest_service_requests_stay_id_index" ON "guest_service_requests" USING btree ("stay_id");--> statement-breakpoint
CREATE INDEX "guest_service_requests_status_index" ON "guest_service_requests" USING btree ("status");--> statement-breakpoint
CREATE INDEX "guests_email_index" ON "guests" USING btree ("email");--> statement-breakpoint
CREATE INDEX "guests_phone_index" ON "guests" USING btree ("phone");--> statement-breakpoint
CREATE INDEX "housekeeping_tasks_room_id_index" ON "housekeeping_tasks" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "housekeeping_tasks_stage_index" ON "housekeeping_tasks" USING btree ("stage");--> statement-breakpoint
CREATE INDEX "maintenance_tickets_room_id_index" ON "maintenance_tickets" USING btree ("room_id");--> statement-breakpoint
CREATE INDEX "maintenance_tickets_status_index" ON "maintenance_tickets" USING btree ("status");--> statement-breakpoint
CREATE INDEX "menu_items_category_id_index" ON "menu_items" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "notifications_created_at_index" ON "notifications" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "order_items_order_id_index" ON "order_items" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "payments_folio_id_index" ON "payments" USING btree ("folio_id");--> statement-breakpoint
CREATE INDEX "payments_reservation_id_index" ON "payments" USING btree ("reservation_id");--> statement-breakpoint
CREATE INDEX "payments_paid_at_index" ON "payments" USING btree ("paid_at");--> statement-breakpoint
CREATE INDEX "refunds_payment_id_index" ON "refunds" USING btree ("payment_id");--> statement-breakpoint
CREATE INDEX "refunds_folio_id_index" ON "refunds" USING btree ("folio_id");--> statement-breakpoint
CREATE INDEX "refunds_refunded_at_index" ON "refunds" USING btree ("refunded_at");--> statement-breakpoint
CREATE INDEX "reservations_check_in_date_check_out_date_status_index" ON "reservations" USING btree ("check_in_date","check_out_date","status");--> statement-breakpoint
CREATE INDEX "reservations_assigned_room_id_check_in_date_index" ON "reservations" USING btree ("assigned_room_id","check_in_date");--> statement-breakpoint
CREATE INDEX "reservations_guest_id_index" ON "reservations" USING btree ("guest_id");--> statement-breakpoint
CREATE INDEX "reservations_created_at_index" ON "reservations" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "restaurant_orders_status_index" ON "restaurant_orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "restaurant_orders_stay_id_index" ON "restaurant_orders" USING btree ("stay_id");--> statement-breakpoint
CREATE INDEX "restaurant_orders_created_at_index" ON "restaurant_orders" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "restaurant_orders_paid_at_index" ON "restaurant_orders" USING btree ("paid_at");--> statement-breakpoint
CREATE INDEX "rooms_floor_status_index" ON "rooms" USING btree ("floor","status");--> statement-breakpoint
CREATE INDEX "rooms_room_type_id_index" ON "rooms" USING btree ("room_type_id");--> statement-breakpoint
CREATE INDEX "stay_rooms_stay_id_index" ON "stay_rooms" USING btree ("stay_id");--> statement-breakpoint
CREATE INDEX "stays_guest_id_index" ON "stays" USING btree ("guest_id");--> statement-breakpoint
CREATE INDEX "stays_check_in_time_index" ON "stays" USING btree ("check_in_time");--> statement-breakpoint
CREATE UNIQUE INDEX "stays_one_guest_per_room" ON "stays" USING btree ("room_id") WHERE status = 'IN_HOUSE';