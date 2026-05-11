-- DROP SCHEMA public;

CREATE SCHEMA public AUTHORIZATION pg_database_owner;

COMMENT ON SCHEMA public IS 'standard public schema';

-- DROP TYPE public."assign_request_status";

CREATE TYPE public."assign_request_status" AS ENUM (
	'pending',
	'approved',
	'rejected');

-- DROP TYPE public."audit_action_category";

CREATE TYPE public."audit_action_category" AS ENUM (
	'login',
	'logout',
	'read_phi',
	'write_phi',
	'config_change',
	'alert_ack',
	'other');

-- DROP TYPE public."care_relationship";

CREATE TYPE public."care_relationship" AS ENUM (
	'primary',
	'consulting',
	'covering');

-- DROP TYPE public."connection_status_enum";

CREATE TYPE public."connection_status_enum" AS ENUM (
	'connected',
	'disconnected');

-- DROP TYPE public."device_type_enum";

CREATE TYPE public."device_type_enum" AS ENUM (
	'multi_sensor',
	'other');

-- DROP TYPE public."gender_enum";

CREATE TYPE public."gender_enum" AS ENUM (
	'male',
	'female');

-- DROP TYPE public."user_role";

CREATE TYPE public."user_role" AS ENUM (
	'doctor',
	'patient',
	'admin',
	'h_admin');

-- DROP TYPE public."vital_status";

CREATE TYPE public."vital_status" AS ENUM (
	'normal',
	'warning',
	'critical');

-- DROP SEQUENCE public.alerts_id_seq;

CREATE SEQUENCE public.alerts_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.assign_req_id_seq;

CREATE SEQUENCE public.assign_req_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.audit_events_id_seq;

CREATE SEQUENCE public.audit_events_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.auth_subjects_id_seq;

CREATE SEQUENCE public.auth_subjects_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.care_team_id_seq;

CREATE SEQUENCE public.care_team_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.clinician_notes_id_seq;

CREATE SEQUENCE public.clinician_notes_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.doctor_doctor_id_seq;

CREATE SEQUENCE public.doctor_doctor_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.model_predictions_id_seq;

CREATE SEQUENCE public.model_predictions_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.model_runs_id_seq;

CREATE SEQUENCE public.model_runs_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.organizations_id_seq;

CREATE SEQUENCE public.organizations_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.patient_device_assignments_id_seq;

CREATE SEQUENCE public.patient_device_assignments_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.patients_id_seq;

CREATE SEQUENCE public.patients_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;
-- DROP SEQUENCE public.users_id_seq;

CREATE SEQUENCE public.users_id_seq
	INCREMENT BY 1
	MINVALUE 1
	MAXVALUE 9223372036854775807
	START 1
	CACHE 1
	NO CYCLE;-- public.auth_subjects definition

-- Drop table

-- DROP TABLE public.auth_subjects;

CREATE TABLE public.auth_subjects (
	id bigserial NOT NULL,
	sub text NOT NULL,
	first_seen_at timestamptz DEFAULT now() NOT NULL,
	last_seen_at timestamptz DEFAULT now() NOT NULL,
	created_at timestamptz DEFAULT now() NOT NULL,
	updated_at timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT auth_subjects_pkey PRIMARY KEY (id),
	CONSTRAINT auth_subjects_sub_key UNIQUE (sub)
);


-- public.devices definition

-- Drop table

-- DROP TABLE public.devices;

CREATE TABLE public.devices (
	device_id text NOT NULL,
	"label" text NULL,
	hardware_model text NULL,
	firmware_version text NULL,
	registered_at timestamptz DEFAULT now() NOT NULL,
	updated_at timestamptz DEFAULT now() NOT NULL,
	meta jsonb DEFAULT '{}'::jsonb NOT NULL,
	battery_level int2 NULL,
	device_type public."device_type_enum" DEFAULT 'multi_sensor'::device_type_enum NOT NULL,
	connection_status public."connection_status_enum" DEFAULT 'disconnected'::connection_status_enum NOT NULL,
	CONSTRAINT devices_battery_level_check CHECK (((battery_level IS NULL) OR ((battery_level >= 0) AND (battery_level <= 100)))),
	CONSTRAINT devices_pkey PRIMARY KEY (device_id)
);


-- public.model_predictions definition

-- Drop table

-- DROP TABLE public.model_predictions;

CREATE TABLE public.model_predictions (
	id bigserial NOT NULL,
	device_id text NOT NULL,
	ts timestamptz DEFAULT now() NOT NULL,
	model_name text DEFAULT 'risk'::text NOT NULL,
	model_version text NULL,
	prediction_horizon_minutes int4 DEFAULT 0 NOT NULL,
	risk_score float4 NULL,
	risk_level int4 NULL,
	probabilities jsonb NULL,
	extra jsonb DEFAULT '{}'::jsonb NOT NULL,
	influx_point_ref text NULL,
	created_at timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT chk_model_pred_horizon CHECK ((prediction_horizon_minutes >= 0)),
	CONSTRAINT model_predictions_pkey PRIMARY KEY (id)
);
CREATE INDEX ix_model_pred_device_ts ON public.model_predictions USING btree (device_id, ts DESC);


-- public.model_runs definition

-- Drop table

-- DROP TABLE public.model_runs;

CREATE TABLE public.model_runs (
	id bigserial NOT NULL,
	external_run_id text NULL,
	model_name text NOT NULL,
	model_version text NULL,
	started_at timestamptz DEFAULT now() NOT NULL,
	finished_at timestamptz NULL,
	metrics jsonb NULL,
	config jsonb NULL,
	dataset_ref text NULL,
	notes text NULL,
	CONSTRAINT model_runs_external_run_id_key UNIQUE (external_run_id),
	CONSTRAINT model_runs_pkey PRIMARY KEY (id)
);


-- public.organizations definition

-- Drop table

-- DROP TABLE public.organizations;

CREATE TABLE public.organizations (
	id bigserial NOT NULL,
	"name" text NOT NULL,
	address text NULL,
	phone text NULL,
	created_at timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT organizations_pkey PRIMARY KEY (id)
);


-- public.users definition

-- Drop table

-- DROP TABLE public.users;

CREATE TABLE public.users (
	id int8 GENERATED ALWAYS AS IDENTITY( INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START 1 CACHE 1 NO CYCLE) NOT NULL,
	email text NOT NULL,
	keycloak_sub text NULL,
	first_name text NOT NULL,
	last_name text NOT NULL,
	"role" public."user_role" NOT NULL,
	avatar_url text NULL,
	organization_id int8 NULL,
	birth_day date NULL,
	contact_no text NULL,
	gender public."gender_enum" NULL,
	is_online bool DEFAULT false NOT NULL,
	created_at timestamptz DEFAULT now() NOT NULL,
	updated_at timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT users_email_key UNIQUE (email),
	CONSTRAINT users_keycloak_sub_key UNIQUE (keycloak_sub),
	CONSTRAINT users_pkey PRIMARY KEY (id),
	CONSTRAINT users_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE SET NULL
);
CREATE INDEX ix_users_org ON public.users USING btree (organization_id);
CREATE INDEX ix_users_role ON public.users USING btree (role);


-- public.assign_req definition

-- Drop table

-- DROP TABLE public.assign_req;

CREATE TABLE public.assign_req (
	id bigserial NOT NULL,
	user_id int8 NOT NULL,
	org_id int8 NOT NULL,
	notes text NULL,
	"role" public."user_role" NOT NULL,
	status public."assign_request_status" DEFAULT 'pending'::assign_request_status NOT NULL,
	created_at timestamptz DEFAULT now() NOT NULL,
	decided_at timestamptz NULL,
	CONSTRAINT assign_req_pkey PRIMARY KEY (id),
	CONSTRAINT assign_req_org_id_fkey FOREIGN KEY (org_id) REFERENCES public.organizations(id) ON DELETE CASCADE,
	CONSTRAINT assign_req_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE
);
CREATE INDEX ix_assign_req_org_status ON public.assign_req USING btree (org_id, status, created_at DESC);


-- public.audit_events definition

-- Drop table

-- DROP TABLE public.audit_events;

CREATE TABLE public.audit_events (
	id bigserial NOT NULL,
	ts timestamptz DEFAULT now() NOT NULL,
	user_id int8 NULL,
	"action" public."audit_action_category" DEFAULT 'other'::audit_action_category NOT NULL,
	action_detail text DEFAULT ''::text NOT NULL,
	actor_role public."user_role" NULL,
	payload jsonb DEFAULT '{}'::jsonb NOT NULL,
	CONSTRAINT audit_events_pkey PRIMARY KEY (id),
	CONSTRAINT audit_events_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL
);
CREATE INDEX ix_audit_ts ON public.audit_events USING btree (ts DESC);
CREATE INDEX ix_audit_user_ts ON public.audit_events USING btree (user_id, ts DESC) WHERE (user_id IS NOT NULL);


-- public.doctor definition

-- Drop table

-- DROP TABLE public.doctor;

CREATE TABLE public.doctor (
	doctor_id bigserial NOT NULL,
	organization_id int8 NULL,
	user_id int8 NOT NULL,
	CONSTRAINT doctor_pkey PRIMARY KEY (doctor_id),
	CONSTRAINT doctor_user_id_key UNIQUE (user_id),
	CONSTRAINT doctor_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE SET NULL,
	CONSTRAINT doctor_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE
);
CREATE INDEX ix_doctor_org ON public.doctor USING btree (organization_id);


-- public.patients definition

-- Drop table

-- DROP TABLE public.patients;

CREATE TABLE public.patients (
	id bigserial NOT NULL,
	organization_id int8 NULL,
	user_id int8 NULL,
	admitted_at timestamptz NULL,
	discharged_at timestamptz NULL,
	risk_score float4 NULL,
	overall_status public."vital_status" NULL,
	created_at timestamptz DEFAULT now() NOT NULL,
	updated_at timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT chk_patients_admit_discharge CHECK (((discharged_at IS NULL) OR (admitted_at IS NULL) OR (discharged_at >= admitted_at))),
	CONSTRAINT patients_pkey PRIMARY KEY (id),
	CONSTRAINT patients_user_id_key UNIQUE (user_id),
	CONSTRAINT patients_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES public.organizations(id) ON DELETE SET NULL,
	CONSTRAINT patients_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL
);
CREATE INDEX ix_patients_org ON public.patients USING btree (organization_id);
CREATE INDEX ix_patients_user ON public.patients USING btree (user_id) WHERE (user_id IS NOT NULL);


-- public.alerts definition

-- Drop table

-- DROP TABLE public.alerts;

CREATE TABLE public.alerts (
	id bigserial NOT NULL,
	device_id text NOT NULL,
	patient_id int8 NULL,
	ts timestamptz NOT NULL,
	pulse int4 NULL,
	blood_oxygen float4 NULL,
	temperature float4 NULL,
	is_falling bool DEFAULT false NOT NULL,
	is_moving bool DEFAULT false NOT NULL,
	hr_status public."vital_status" NULL,
	spo2_status public."vital_status" NULL,
	temp_status public."vital_status" NULL,
	reason text NOT NULL,
	acknowledged bool DEFAULT false NOT NULL,
	created_at timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT alerts_pkey PRIMARY KEY (id),
	CONSTRAINT alerts_device_id_fkey FOREIGN KEY (device_id) REFERENCES public.devices(device_id) ON DELETE CASCADE,
	CONSTRAINT alerts_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE SET NULL
);
CREATE INDEX ix_alerts_device_ts ON public.alerts USING btree (device_id, ts DESC);
CREATE INDEX ix_alerts_patient_ts ON public.alerts USING btree (patient_id, ts DESC) WHERE (patient_id IS NOT NULL);
CREATE INDEX ix_alerts_unack ON public.alerts USING btree (acknowledged, ts DESC);


-- public.care_team definition

-- Drop table

-- DROP TABLE public.care_team;

CREATE TABLE public.care_team (
	id bigserial NOT NULL,
	patient_id int8 NOT NULL,
	doctor_id int8 NOT NULL,
	relationship public."care_relationship" DEFAULT 'primary'::care_relationship NOT NULL,
	created_at timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT care_team_doctor_id_patient_id_key UNIQUE (doctor_id, patient_id),
	CONSTRAINT care_team_pkey PRIMARY KEY (id),
	CONSTRAINT care_team_doctor_id_fkey FOREIGN KEY (doctor_id) REFERENCES public.doctor(doctor_id) ON DELETE CASCADE,
	CONSTRAINT care_team_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE
);
CREATE INDEX ix_care_team_doctor ON public.care_team USING btree (doctor_id);
CREATE INDEX ix_care_team_patient ON public.care_team USING btree (patient_id);


-- public.clinician_notes definition

-- Drop table

-- DROP TABLE public.clinician_notes;

CREATE TABLE public.clinician_notes (
	id bigserial NOT NULL,
	patient_id int8 NOT NULL,
	doctor_id int8 NULL,
	note text NOT NULL,
	created_at timestamptz DEFAULT now() NOT NULL,
	updated_at timestamptz DEFAULT now() NOT NULL,
	CONSTRAINT clinician_notes_pkey PRIMARY KEY (id),
	CONSTRAINT clinician_notes_doctor_id_fkey FOREIGN KEY (doctor_id) REFERENCES public.doctor(doctor_id) ON DELETE SET NULL,
	CONSTRAINT clinician_notes_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE
);
CREATE INDEX ix_clinician_notes_patient ON public.clinician_notes USING btree (patient_id, created_at DESC);


-- public.patient_device_assignments definition

-- Drop table

-- DROP TABLE public.patient_device_assignments;

CREATE TABLE public.patient_device_assignments (
	id bigserial NOT NULL,
	patient_id int8 NOT NULL,
	device_id text NOT NULL,
	valid_from timestamptz DEFAULT now() NOT NULL,
	valid_to timestamptz NULL,
	CONSTRAINT chk_pda_window CHECK (((valid_to IS NULL) OR (valid_to > valid_from))),
	CONSTRAINT patient_device_assignments_pkey PRIMARY KEY (id),
	CONSTRAINT patient_device_assignments_device_id_fkey FOREIGN KEY (device_id) REFERENCES public.devices(device_id) ON DELETE CASCADE,
	CONSTRAINT patient_device_assignments_patient_id_fkey FOREIGN KEY (patient_id) REFERENCES public.patients(id) ON DELETE CASCADE
);
CREATE INDEX ix_pda_device ON public.patient_device_assignments USING btree (device_id, valid_from DESC);
CREATE INDEX ix_pda_patient ON public.patient_device_assignments USING btree (patient_id, valid_from DESC);
