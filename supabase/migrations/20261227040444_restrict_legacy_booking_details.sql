-- The legacy owner-executed view contains customer and financial information.
-- Application interfaces use separately authorized contracts.
REVOKE ALL PRIVILEGES ON TABLE public.booking_details FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.booking_details TO service_role;
