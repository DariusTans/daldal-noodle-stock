-- v2 documents are schemaVersion 7. Stored v1 documents (6) stay valid until the server
-- migrates them (the API replaces them with an empty v7 document on the next write).
alter table public.shop_state drop constraint shop_state_document;
alter table public.shop_state add constraint shop_state_document check (
  jsonb_typeof(data) = 'object'
  and data ->> 'schemaVersion' in ('6', '7')
  and (data ->> 'revision')::bigint = revision
);
