-- =============================================================================
-- Baseline LocaMed — schema de producao derivado de prisma/schema.prisma
-- =============================================================================
-- Esta migration substitui o modelo legado (tabelas em PascalCase, id TEXT,
-- sem enums e sem 9 das 15 tabelas exigidas pelo Prisma Client), que nunca
-- produziu um banco compativel com a aplicacao.
--
-- Regras:
-- - Espelhar exatamente o schema versionado: 15 tabelas, 14 enums, nomes
--   snake_case (via @@map) e tipos UUID/TIMESTAMPTZ/NUMERIC do schema.
-- - Indices parciais e constraints de negocio ficam na migration seguinte
--   (20261215000000_hardening_constraints), pois nao sao representaveis no
--   schema.prisma.
-- - Nenhuma operacao destrutiva: esta migration apenas cria objetos novos em
--   banco vazio.
-- =============================================================================

-- CreateEnum
CREATE TYPE "CompanyPlan" AS ENUM ('free', 'basic', 'pro', 'enterprise');
CREATE TYPE "UserRole" AS ENUM ('super_admin', 'admin', 'operator', 'driver', 'medical_partner', 'clinic_partner');
CREATE TYPE "ChairStatus" AS ENUM ('available', 'reserved', 'in_delivery', 'rented', 'in_pickup', 'sanitization', 'maintenance', 'inactive');
CREATE TYPE "ChairBlockType" AS ENUM ('maintenance', 'sanitization', 'manual', 'administrative');
CREATE TYPE "ReservationStatus" AS ENUM ('pending', 'confirmed', 'active', 'completed', 'cancelled');
CREATE TYPE "PaymentStatus" AS ENUM ('pending', 'awaiting', 'paid', 'overdue', 'refunded');
CREATE TYPE "DeliveryType" AS ENUM ('delivery', 'pickup');
CREATE TYPE "PartnerType" AS ENUM ('medical', 'clinic');
CREATE TYPE "TransactionType" AS ENUM ('charge', 'refund', 'commission_payment');
CREATE TYPE "TransactionStatus" AS ENUM ('pending', 'processing', 'paid', 'failed', 'refunded', 'cancelled');
CREATE TYPE "CommissionStatus" AS ENUM ('pending', 'approved', 'paid', 'cancelled');
CREATE TYPE "AuditAction" AS ENUM ('CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'LOGOUT', 'PAYMENT', 'CONTRACT', 'VIEW', 'EXPORT');
CREATE TYPE "NotificationChannel" AS ENUM ('whatsapp', 'email', 'sms');
CREATE TYPE "NotificationStatus" AS ENUM ('pending', 'sent', 'failed', 'cancelled');

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "document" VARCHAR(20) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "phone" VARCHAR(20),
    "address" VARCHAR(500),
    "number" VARCHAR(20),
    "complement" VARCHAR(100),
    "neighborhood" VARCHAR(100),
    "city" VARCHAR(100),
    "state" VARCHAR(2),
    "zip_code" VARCHAR(9),
    "plan" "CompanyPlan" NOT NULL DEFAULT 'free',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "role" "UserRole" NOT NULL,
    "phone" VARCHAR(20),
    "avatar_url" VARCHAR(1000),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "clients" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "cpf" VARCHAR(14) NOT NULL,
    "rg" VARCHAR(20),
    "birth_date" DATE,
    "phone" VARCHAR(20) NOT NULL,
    "whatsapp" VARCHAR(20),
    "email" VARCHAR(255),
    "zip_code" VARCHAR(9),
    "address" VARCHAR(500),
    "number" VARCHAR(20),
    "complement" VARCHAR(100),
    "neighborhood" VARCHAR(100),
    "city" VARCHAR(100),
    "state" VARCHAR(2),
    "doctor" VARCHAR(255),
    "hospital" VARCHAR(255),
    "surgery_date" DATE,
    "notes" TEXT,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chairs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "patrimony_number" VARCHAR(100),
    "model" VARCHAR(255),
    "manufacturer" VARCHAR(255),
    "acquisition_date" DATE,
    "acquisition_value" NUMERIC(10, 2),
    "status" "ChairStatus" NOT NULL DEFAULT 'available',
    "notes" TEXT,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "chairs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "chair_blocks" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "chair_id" UUID NOT NULL,
    "type" "ChairBlockType" NOT NULL,
    "reason" TEXT NOT NULL,
    "blocked_by" UUID NOT NULL,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "resolved_at" TIMESTAMPTZ(6),
    "resolved_by" UUID,
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "chair_blocks_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "reservations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "chair_id" UUID NOT NULL,
    "partner_id" UUID,
    "start_date" DATE NOT NULL,
    "end_date" DATE NOT NULL,
    "status" "ReservationStatus" NOT NULL DEFAULT 'pending',
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'pending',
    "daily_rate" NUMERIC(10, 2) NOT NULL,
    "total_days" INTEGER NOT NULL,
    "total_amount" NUMERIC(10, 2) NOT NULL,
    "discount" NUMERIC(10, 2) NOT NULL DEFAULT 0,
    "final_amount" NUMERIC(10, 2) NOT NULL,
    "payment_method" VARCHAR(50),
    "notes" TEXT,
    "asaas_charge_id" VARCHAR(255),
    "referral_code" VARCHAR(50),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "reservations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "deliveries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "driver_id" UUID,
    "type" "DeliveryType" NOT NULL,
    "scheduled_at" TIMESTAMPTZ(6) NOT NULL,
    "completed_at" TIMESTAMPTZ(6),
    "address" VARCHAR(500) NOT NULL,
    "notes" TEXT,
    "latitude" NUMERIC(10, 8),
    "longitude" NUMERIC(11, 8),
    "signature_url" VARCHAR(1000),
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "deliveries_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "delivery_photos" (
    "id" UUID NOT NULL,
    "delivery_id" UUID NOT NULL,
    "url" VARCHAR(1000) NOT NULL,
    "caption" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "delivery_photos_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "financial_transactions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "type" "TransactionType" NOT NULL,
    "amount" NUMERIC(10, 2) NOT NULL,
    "status" "TransactionStatus" NOT NULL DEFAULT 'pending',
    "payment_method" VARCHAR(50),
    "asaas_id" VARCHAR(255),
    "asaas_link" VARCHAR(1000),
    "due_date" DATE NOT NULL,
    "paid_at" TIMESTAMPTZ(6),
    "description" VARCHAR(500) NOT NULL,
    "metadata" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "financial_transactions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "contracts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "storage_url" VARCHAR(1000) NOT NULL,
    "signed_at" TIMESTAMPTZ(6),
    "signed_by" VARCHAR(255),
    "signature_ip" VARCHAR(50),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "contracts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "partners" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" "PartnerType" NOT NULL,
    "name" VARCHAR(255) NOT NULL,
    "specialty" VARCHAR(255),
    "referral_code" VARCHAR(50) NOT NULL,
    "commission_rate" NUMERIC(5, 2) NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "partners_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "commissions" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "partner_id" UUID NOT NULL,
    "reservation_id" UUID NOT NULL,
    "amount" NUMERIC(10, 2) NOT NULL,
    "percentage" NUMERIC(5, 2) NOT NULL,
    "status" "CommissionStatus" NOT NULL DEFAULT 'pending',
    "paid_at" TIMESTAMPTZ(6),
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "commissions_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "user_id" UUID,
    "action" "AuditAction" NOT NULL,
    "entity" VARCHAR(100) NOT NULL,
    "entity_id" VARCHAR(255),
    "old_values" JSONB,
    "new_values" JSONB,
    "ip" VARCHAR(50),
    "user_agent" VARCHAR(500),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(50) NOT NULL,
    "event_id" VARCHAR(255) NOT NULL,
    "event_type" VARCHAR(100) NOT NULL,
    "payload" JSONB NOT NULL,
    "processed_at" TIMESTAMPTZ(6),
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "notification_queue" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "channel" "NotificationChannel" NOT NULL,
    "recipient" VARCHAR(255) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "NotificationStatus" NOT NULL DEFAULT 'pending',
    "sent_at" TIMESTAMPTZ(6),
    "error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notification_queue_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "companies_document_key" ON "companies"("document");

CREATE INDEX "idx_users_company_role" ON "users"("company_id", "role");
CREATE INDEX "idx_users_company_active" ON "users"("company_id", "active");
CREATE UNIQUE INDEX "uq_users_company_email" ON "users"("company_id", "email");

CREATE INDEX "idx_clients_company_cpf" ON "clients"("company_id", "cpf");
CREATE INDEX "idx_clients_company_name" ON "clients"("company_id", "name");
CREATE INDEX "idx_clients_company_phone" ON "clients"("company_id", "phone");

CREATE INDEX "idx_chairs_company_code" ON "chairs"("company_id", "code");
CREATE INDEX "idx_chairs_company_status" ON "chairs"("company_id", "status");

CREATE INDEX "idx_chair_blocks_chair_dates" ON "chair_blocks"("chair_id", "start_date", "end_date");
CREATE INDEX "idx_chair_blocks_company" ON "chair_blocks"("company_id", "created_at" DESC);

CREATE INDEX "idx_reservations_chair_dates" ON "reservations"("chair_id", "start_date", "end_date");
CREATE INDEX "idx_reservations_company_status" ON "reservations"("company_id", "status", "created_at" DESC);
CREATE INDEX "idx_reservations_client" ON "reservations"("company_id", "client_id", "created_at" DESC);
CREATE INDEX "idx_reservations_partner" ON "reservations"("company_id", "partner_id", "created_at" DESC);
CREATE UNIQUE INDEX "reservations_asaas_charge_id_key" ON "reservations"("asaas_charge_id");

CREATE UNIQUE INDEX "uq_deliveries_reservation_type" ON "deliveries"("reservation_id", "type");
CREATE INDEX "idx_deliveries_driver_date" ON "deliveries"("driver_id", "scheduled_at");
CREATE INDEX "idx_deliveries_reservation" ON "deliveries"("reservation_id");
CREATE INDEX "idx_deliveries_company_type" ON "deliveries"("company_id", "type", "scheduled_at");

CREATE INDEX "idx_delivery_photos_delivery" ON "delivery_photos"("delivery_id");

CREATE INDEX "idx_financial_company_date" ON "financial_transactions"("company_id", "created_at" DESC);
CREATE INDEX "idx_financial_company_status" ON "financial_transactions"("company_id", "status", "due_date");
CREATE INDEX "idx_financial_reservation" ON "financial_transactions"("reservation_id");
CREATE UNIQUE INDEX "financial_transactions_asaas_id_key" ON "financial_transactions"("asaas_id");

CREATE UNIQUE INDEX "uq_contracts_reservation_version" ON "contracts"("reservation_id", "version");
CREATE INDEX "idx_contracts_reservation_version" ON "contracts"("company_id", "reservation_id", "version" DESC);

CREATE UNIQUE INDEX "partners_user_id_key" ON "partners"("user_id");
CREATE INDEX "idx_partners_company_active" ON "partners"("company_id", "active");
CREATE INDEX "idx_partners_referral_code" ON "partners"("referral_code");

CREATE INDEX "idx_commissions_partner_status" ON "commissions"("partner_id", "status", "created_at" DESC);
CREATE INDEX "idx_commissions_company_status" ON "commissions"("company_id", "status", "created_at" DESC);

CREATE INDEX "idx_audit_company_date" ON "audit_logs"("company_id", "created_at" DESC);
CREATE INDEX "idx_audit_entity" ON "audit_logs"("company_id", "entity", "entity_id");
CREATE INDEX "idx_audit_user" ON "audit_logs"("company_id", "user_id", "created_at" DESC);

CREATE UNIQUE INDEX "uq_webhook_events_provider_event" ON "webhook_events"("provider", "event_id");
CREATE INDEX "idx_webhook_events_provider_date" ON "webhook_events"("provider", "created_at" DESC);

CREATE INDEX "idx_notifications_pending" ON "notification_queue"("status", "created_at" ASC);
CREATE INDEX "idx_notifications_company_status" ON "notification_queue"("company_id", "status");

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "clients" ADD CONSTRAINT "clients_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "chairs" ADD CONSTRAINT "chairs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "chair_blocks" ADD CONSTRAINT "chair_blocks_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "chair_blocks" ADD CONSTRAINT "chair_blocks_chair_id_fkey" FOREIGN KEY ("chair_id") REFERENCES "chairs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "chair_blocks" ADD CONSTRAINT "chair_blocks_blocked_by_fkey" FOREIGN KEY ("blocked_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "chair_blocks" ADD CONSTRAINT "chair_blocks_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "reservations" ADD CONSTRAINT "reservations_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_client_id_fkey" FOREIGN KEY ("client_id") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_chair_id_fkey" FOREIGN KEY ("chair_id") REFERENCES "chairs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reservations" ADD CONSTRAINT "reservations_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "deliveries" ADD CONSTRAINT "deliveries_driver_id_fkey" FOREIGN KEY ("driver_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "delivery_photos" ADD CONSTRAINT "delivery_photos_delivery_id_fkey" FOREIGN KEY ("delivery_id") REFERENCES "deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "financial_transactions" ADD CONSTRAINT "financial_transactions_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "contracts" ADD CONSTRAINT "contracts_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "contracts" ADD CONSTRAINT "contracts_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "partners" ADD CONSTRAINT "partners_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "partners" ADD CONSTRAINT "partners_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "commissions" ADD CONSTRAINT "commissions_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_partner_id_fkey" FOREIGN KEY ("partner_id") REFERENCES "partners"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "commissions" ADD CONSTRAINT "commissions_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "reservations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "notification_queue" ADD CONSTRAINT "notification_queue_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
