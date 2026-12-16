create table if not exists public.admin_users (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create or replace function public.is_nexora_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.admin_users where user_id = auth.uid()
  );
$$;

revoke all on function public.is_nexora_admin() from public;
grant execute on function public.is_nexora_admin() to anon, authenticated;

create table if not exists public.products (
  id text primary key,
  name text not null check (length(name) between 2 and 120),
  price numeric(10,2) not null check (price >= 0),
  category text not null check (length(category) between 2 and 80),
  summary text not null default '',
  description text not null default '',
  image text not null default '',
  featured boolean not null default false,
  gift jsonb,
  published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.products add column if not exists summary text not null default '';

create table if not exists public.store_settings (
  setting_key text primary key,
  setting_value jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null default '',
  email text not null check (length(email) <= 254),
  phone text not null default '',
  city text not null default '',
  address text not null default '',
  reference text not null default '',
  items jsonb not null check (jsonb_typeof(items) = 'array'),
  subtotal numeric(10,2) not null check (subtotal >= 0),
  discount numeric(10,2) not null check (discount >= 0 and discount <= subtotal),
  total numeric(10,2) not null check (total = subtotal - discount),
  status text not null default 'requested'
    check (status in ('requested', 'confirmed', 'scheduled', 'delivered', 'cancelled')),
  delivery_date date,
  email_reminder_consent boolean not null default false,
  reminder_at timestamptz,
  reminder_claimed_at timestamptz,
  reminder_sent_at timestamptz,
  created_at timestamptz not null default now(),
  constraint orders_email_for_reminder check (email_reminder_consent = false or length(email) > 3),
  constraint orders_delivery_friday_or_saturday
    check (delivery_date is null or extract(isodow from delivery_date) in (5, 6)),
  constraint orders_reminder_requires_consent
    check (email_reminder_consent or reminder_at is null)
);

create table if not exists public.store_visits (
  visit_day date not null,
  visitor_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (visit_day, visitor_id)
);

alter table public.admin_users enable row level security;
alter table public.products enable row level security;
alter table public.store_settings enable row level security;
alter table public.orders enable row level security;
alter table public.store_visits enable row level security;

grant select on public.products, public.store_settings to anon, authenticated;
grant insert, update on public.products, public.store_settings to authenticated;
grant select on public.admin_users to authenticated;
grant insert on public.orders to anon, authenticated;
grant select, update on public.orders to authenticated;
grant insert on public.store_visits to anon, authenticated;
grant select on public.store_visits to authenticated;

drop policy if exists "Admin can read own membership" on public.admin_users;
create policy "Admin can read own membership"
  on public.admin_users for select to authenticated
  using (user_id = auth.uid());

drop policy if exists "Published products are public" on public.products;
create policy "Published products are public"
  on public.products for select to anon, authenticated
  using (published or public.is_nexora_admin());

drop policy if exists "Admins manage products" on public.products;
create policy "Admins manage products"
  on public.products for all to authenticated
  using (public.is_nexora_admin())
  with check (public.is_nexora_admin());

drop policy if exists "Store settings are public to read" on public.store_settings;
create policy "Store settings are public to read"
  on public.store_settings for select to anon, authenticated
  using (setting_key in ('discount_rules', 'delivery_schedule') or public.is_nexora_admin());

drop policy if exists "Admins manage store settings" on public.store_settings;
create policy "Admins manage store settings"
  on public.store_settings for all to authenticated
  using (public.is_nexora_admin())
  with check (public.is_nexora_admin());

drop policy if exists "Customers can create opted-in reminder requests" on public.orders;
create policy "Customers can create opted-in reminder requests"
  on public.orders for insert to anon, authenticated
  with check (
    email_reminder_consent = true
    and length(email) > 3
    and status = 'requested'
    and delivery_date is null
    and reminder_at is null
    and reminder_sent_at is null
    and reminder_claimed_at is null
  );

drop policy if exists "Admins can view orders" on public.orders;
create policy "Admins can view orders"
  on public.orders for select to authenticated
  using (public.is_nexora_admin());

drop policy if exists "Admins can update orders" on public.orders;
create policy "Admins can update orders"
  on public.orders for update to authenticated
  using (public.is_nexora_admin())
  with check (public.is_nexora_admin());

drop policy if exists "Visitors can register anonymous daily visits" on public.store_visits;
create policy "Visitors can register anonymous daily visits"
  on public.store_visits for insert to anon, authenticated
  with check (visit_day between current_date - 1 and current_date + 1);

drop policy if exists "Admins can read anonymous daily visits" on public.store_visits;
create policy "Admins can read anonymous daily visits"
  on public.store_visits for select to authenticated
  using (public.is_nexora_admin());

insert into public.products (id, name, price, category, summary, description, image, featured, gift)
values
  ('airpods-3-pro', 'AirPods 3 Pro ANC', 30, 'Audífonos', 'Audífonos inalámbricos con estuche de carga y protectores gratis al comprar dos.', 'Una alternativa inalámbrica para escuchar música, ver videos y atender llamadas durante el día. Su estuche permite guardar y recargar los audífonos entre usos. El catálogo los identifica como AirPods 3 Pro ANC; consulta disponibilidad, compatibilidad y funciones exactas antes de confirmar. Al llevar dos unidades se incluyen protectores de auriculares gratis y se aplica el descuento correspondiente.', '/assets/airpods-3-pro-new.jpeg', true, '{"minimumQuantity":2,"name":"Protectores de auriculares","label":"Compra 2 y recibe protectores de auriculares gratis"}'::jsonb),
  ('airpods-4', 'AirPods 4.ª generación', 20, 'Audífonos', 'Audífonos inalámbricos de diseño abierto con estuche de carga.', 'Audífonos inalámbricos de diseño abierto, presentados con estuche de carga. Son una opción práctica para escuchar contenido y atender llamadas sin cables. La foto del producto muestra el formato de los audífonos y su estuche; consulta compatibilidad, disponibilidad y características específicas antes de hacer tu pedido.', '/assets/airpods-4-new.jpeg', false, null),
  ('airpods-2', 'AirPods 2.ª generación', 20, 'Audífonos', 'Presentación inalámbrica con puntas de silicona y estuche de carga.', 'Audífonos inalámbricos presentados con puntas de silicona y estuche de carga, según la imagen del producto. Su formato busca ofrecer un ajuste distinto al diseño abierto. Antes de comprar, confirma con nosotros la compatibilidad con tu equipo, el contenido de la caja y la disponibilidad de esta presentación.', '/assets/airpods-2-new.jpeg', false, null),
  ('airpods-max', 'AirPods MAX', 32, 'Audífonos', 'Audífonos de diadema con almohadillas amplias y acabado claro.', 'Audífonos inalámbricos de formato over-ear, con diadema y almohadillas amplias que cubren la oreja. Su diseño es una alternativa a los modelos compactos para escuchar música, videos y otros contenidos. Pregunta por disponibilidad, compatibilidad y detalles de la presentación antes de coordinar tu compra.', '/assets/airpods-max-new.jpeg', true, null),
  ('harvic-20000', 'Batería Harvic 20.000 mAh', 32, 'Power Banks', 'Batería portátil Harvic de 20.000 mAh; incluye cable de regalo para router.', 'Power bank Harvic PB-612 con capacidad indicada de 20.000 mAh y carga rápida marcada como 22,5 W en su empaque. Incluye un cable de regalo para conectar el router. Puede servir como alternativa para mantener un equipo compatible con energía durante un corte, pero la duración depende del consumo y no se garantiza una autonomía específica. Confirma los puertos, compatibilidad y contenido antes de comprar.', '/assets/harvic-20000-new.jpeg', true, '{"minimumQuantity":1,"name":"Cable para conectar el router","label":"Incluye cable de regalo para conectar el router"}'::jsonb),
  ('powerbank-apple-5000', 'Power Bank magnético 5.000 mAh', 18, 'Power Banks', 'Power bank magnético compacto, con capacidad indicada de 5.000 mAh.', 'Batería portátil magnética con capacidad de 5.000 mAh indicada en el empaque. Su formato compacto está pensado para llevar energía adicional contigo y acoplarse a equipos compatibles. La carga inalámbrica o magnética depende del modelo del teléfono; confirma compatibilidad y forma de uso antes de hacer tu pedido.', '/assets/powerbank-5000-new.jpeg', false, null),
  ('powerbank-apple-10000', 'Power Bank magnético 10.000 mAh', 25, 'Power Banks', 'Power bank magnético de 10.000 mAh para llevar energía extra.', 'Batería portátil magnética con capacidad de 10.000 mAh indicada en el empaque. Es una opción para tener una reserva de energía durante salidas o jornadas fuera de casa. La compatibilidad magnética depende del dispositivo y su configuración; consulta con nosotros antes de comprar para revisar si funciona con tu equipo.', '/assets/powerbank-10000-new.jpeg', false, null),
  ('smart-watch-ultra-3', 'Smart Watch Ultra 3', 35, 'Smart Watches', 'Reloj inteligente de diseño deportivo con correa naranja.', 'Reloj inteligente de apariencia deportiva, caja de bordes marcados y correa naranja, tal como se muestra en la fotografía. Su pantalla permite consultar la interfaz del reloj y su diseño es adecuado para uso cotidiano. Las funciones, compatibilidad con teléfonos, contenido de la caja y resistencia deben confirmarse antes de la compra.', '/assets/smart-watch-ultra-3-new.jpeg', true, null),
  ('charger-20', 'Cargador 20 W', 35, 'Cargadores', 'Cargador de 20 W con cabezal y cable incluidos.', 'Presentación de cargador con potencia indicada de 20 W, cabezal y cable incluidos. Puede ser una opción para cargar dispositivos compatibles; la velocidad y compatibilidad dependen del equipo y del cable utilizado. Consulta el tipo de conector y la disponibilidad de cabezal o cable por separado antes de coordinar tu pedido.', '/assets/Gemini_Generated_Image_8b581c579fdbbbff (1).jpeg', false, null),
  ('charger-40', 'Cargador 40 W', 45, 'Cargadores', 'Cargador de 40 W con cabezal y cable incluidos.', 'Presentación de cargador identificada como 40 W, con cabezal y cable incluidos. Su potencia disponible se aprovecha solo con equipos y cables compatibles, por lo que conviene verificar el modelo de tu dispositivo antes de comprar. Escríbenos para confirmar el tipo de conector y si hay componentes disponibles por separado.', '/assets/Gemini_Generated_Image_8b581c579fdbbbff (2).jpeg', false, null),
  ('charger-60', 'Cargador 60 W', 60, 'Cargadores', 'Cargador de 60 W con cabezal y cable incluidos.', 'Presentación de cargador de 60 W con cabezal y cable incluidos. Está pensado para equipos que admitan esta potencia; el dispositivo regula la carga según sus especificaciones y el cable compatible. Confirma con nosotros el conector, la compatibilidad de tu equipo y la disponibilidad de piezas por separado.', '/assets/Gemini_Generated_Image_8b581c579fdbbbff (3).jpeg', false, null)
on conflict (id) do update set
  name = excluded.name,
  price = excluded.price,
  category = excluded.category,
  summary = excluded.summary,
  description = excluded.description,
  image = excluded.image,
  featured = excluded.featured,
  gift = excluded.gift;

insert into public.store_settings (setting_key, setting_value)
values
  ('discount_rules', '[{"minimumQuantity":2,"percentage":5},{"minimumQuantity":3,"percentage":8},{"minimumQuantity":4,"percentage":10,"maximum":10}]'::jsonb),
  ('delivery_schedule', '{"days":["Friday","Saturday"],"timezone":"America/Guayaquil"}'::jsonb)
on conflict (setting_key) do nothing;
