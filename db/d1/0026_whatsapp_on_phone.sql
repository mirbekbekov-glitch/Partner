-- Есть ли WhatsApp на номере заявителя.
-- Агенту не нужно спрашивать лишний раз: он уже знает, куда писать.
alter table requests add column whatsapp_on_phone integer not null default 0
  check (whatsapp_on_phone in (0, 1));
