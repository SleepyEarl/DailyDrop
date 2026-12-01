INSERT INTO categories (id, name, slug)
VALUES
  ('11111111-1111-4111-8111-111111111101', 'Desk Setup', 'desk-setup'),
  ('11111111-1111-4111-8111-111111111102', 'Everyday Carry', 'everyday-carry'),
  ('11111111-1111-4111-8111-111111111103', 'Drinkware', 'drinkware'),
  ('11111111-1111-4111-8111-111111111104', 'Accessories', 'accessories'),
  ('11111111-1111-4111-8111-111111111105', 'Limited Drops', 'limited-drops')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO products (
  id, category_id, name, description, price, stock, image_url,
  is_active, is_drop, max_per_order
)
VALUES
  (
    '22222222-2222-4222-8222-222222222201',
    (SELECT id FROM categories WHERE slug = 'desk-setup'),
    'Minimal Desk Mat',
    'A clean, durable surface for everyday desk work.',
    1299, 12, '/products/drop-01-minimal-desk-mat.jpg', true, true, 3
  ),
  (
    '22222222-2222-4222-8222-222222222202',
    (SELECT id FROM categories WHERE slug = 'drinkware'),
    'Thermal Tumbler 20oz',
    'Insulated tumbler for hot and cold drinks.',
    899, 18, '/products/drop-02-thermal-tumbler-20oz.jpg', true, true, 4
  ),
  (
    '22222222-2222-4222-8222-222222222203',
    (SELECT id FROM categories WHERE slug = 'everyday-carry'),
    'Ripstop Sling Bag',
    'Lightweight everyday carry sling with durable ripstop fabric.',
    1599, 8, '/products/drop-03-ripstop-sling-bag.jpg', true, true, 2
  ),
  (
    '22222222-2222-4222-8222-222222222204',
    (SELECT id FROM categories WHERE slug = 'accessories'),
    'Studio Coiled Cable',
    'A compact coiled cable for a tidy desk setup.',
    1199, 15, '/products/drop-04-studio-coiled-cable.jpg', true, true, 4
  ),
  (
    '22222222-2222-4222-8222-222222222205',
    (SELECT id FROM categories WHERE slug = 'desk-setup'),
    'Aluminum Monitor Riser',
    'Raise your display and free up desk space.',
    1899, 10, '/products/aluminum-monitor-riser.jpg', true, false, 5
  ),
  (
    '22222222-2222-4222-8222-222222222206',
    (SELECT id FROM categories WHERE slug = 'everyday-carry'),
    'Titanium Key Organizer',
    'A slim organizer for a quieter, lighter key set.',
    749, 20, '/products/matte-titanium-key-organizer.jpg', true, false, 5
  )
ON CONFLICT (id) DO NOTHING;

INSERT INTO coupons (
  code, discount_type, discount_value, min_spend, max_uses, is_active
)
VALUES ('DROP10', 'percentage', 10, 0, 1000, true)
ON CONFLICT (code) DO NOTHING;
