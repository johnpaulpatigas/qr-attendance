-- ==============================================================================
-- Migration: Add time_in and time_out to session_type enum
-- ==============================================================================

ALTER TYPE public.session_type ADD VALUE IF NOT EXISTS 'time_in';
ALTER TYPE public.session_type ADD VALUE IF NOT EXISTS 'time_out';
