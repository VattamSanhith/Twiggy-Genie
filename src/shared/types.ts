export type DietType = 'veg' | 'jain' | 'eggetarian' | 'nonveg';

export type VegType = 'veg' | 'egg' | 'nonveg';

export type OrderStatus =
  | 'PLACED'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'CANCELLED';

export const ORDER_LIFECYCLE: OrderStatus[] = [
  'PLACED',
  'ACCEPTED',
  'PREPARING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
];

export const CITIES = [
  'Bengaluru',
  'Mumbai',
  'Delhi',
  'Hyderabad',
  'Pune',
  'Chennai',
] as const;

export type CityName = (typeof CITIES)[number];

export const CITY_COORDS: Record<string, { lat: number; lng: number; defaultAddress: string }> = {
  Bengaluru: { lat: 12.968, lng: 77.5871, defaultAddress: '42 Indiranagar 100ft Rd, Bengaluru' },
  Mumbai: { lat: 19.059, lng: 72.8782, defaultAddress: '18 Bandra West, Pali Hill, Mumbai' },
  Delhi: { lat: 28.6225, lng: 77.2146, defaultAddress: '11 Connaught Place, New Delhi' },
  Hyderabad: { lat: 17.3892, lng: 78.4804, defaultAddress: '24 Jubilee Hills Rd 36, Hyderabad' },
  Pune: { lat: 18.5116, lng: 73.8745, defaultAddress: '7 Koregaon Park Lane 5, Pune' },
  Chennai: { lat: 13.0689, lng: 80.2747, defaultAddress: '15 Adyar Sardar Patel Rd, Chennai' },
};

export const ALLERGENS = [
  'gluten',
  'tree_nut',
  'peanut',
  'soy',
  'dairy',
  'egg',
  'shellfish',
] as const;

export type AllergenName = (typeof ALLERGENS)[number];

export const HIGH_VALUE_THRESHOLD_INR = 2000;

export interface UserProfile {
  id: string;
  email: string;
  name: string;
  city: string;
  address: string;
  lat: number;
  lng: number;
  diet: DietType;
  allergens: string[];
  budget: number | null;
  created_at: string;
}

export interface Restaurant {
  id: string;
  name: string;
  city: string;
  cuisine: string;
  description: string;
  safe_description: string;
  injection_detected: boolean;
  injection_reasons: string[];
  lat: number;
  lng: number;
  rating: number;
  open_hours: string;
  is_open: boolean;
  price_band: number;
  distance_km?: number;
  travel_minutes?: number;
  eta_minutes?: number;
  avg_price?: number;
  matching_dishes_count?: number;
}

export interface Dish {
  id: string;
  restaurant_id: string;
  restaurant_name?: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  price: number;
  prep_minutes: number;
  rating: number;
  eta_minutes?: number;
  safe_for_user?: boolean;
  safety_issues?: string[];
}

export interface CartItem {
  dish_id: string;
  restaurant_id: string;
  restaurant_name: string;
  name: string;
  veg_type: VegType;
  jain_friendly: boolean;
  spice_level: number;
  allergens: string[];
  unit_price: number;
  quantity: number;
  line_total: number;
  prep_minutes: number;
  note: string | null;
}

export interface CartSummary {
  user_id: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  restaurant_is_open: boolean | null;
  items: CartItem[];
  item_count: number;
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  eta_minutes: number | null;
  requires_high_value_confirm: boolean;
  budget_exceeded: boolean;
  user_budget: number | null;
  safety_ok: boolean;
  safety_issues: string[];
}

export interface OrderPreview {
  confirmation_id: string;
  expires_at: string;
  ttl_seconds: number;
  cart: CartSummary;
  delivery_address: string;
  requires_high_value_confirmation: boolean;
  high_value_threshold: number;
  high_value_warning: string | null;
  message: string;
}

export interface OrderTimelineEntry {
  status: OrderStatus;
  at: string;
  note: string;
}

export interface Order {
  id: string;
  user_id: string;
  restaurant_id: string;
  restaurant_name: string;
  status: OrderStatus;
  items: CartItem[];
  subtotal: number;
  delivery_fee: number;
  taxes: number;
  total: number;
  delivery_address: string;
  eta_minutes: number;
  confirmation_id: string;
  timeline: OrderTimelineEntry[];
  created_at: string;
  updated_at: string;
}

export interface ToolTraceEvent {
  id: string;
  name: string;
  args: Record<string, unknown>;
  duration_ms?: number;
  ok?: boolean;
  blocked?: boolean;
  summary?: string;
  result?: unknown;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  created_at: string;
  tool_calls?: ToolTraceEvent[];
  preview?: OrderPreview | null;
  order?: Order | null;
  restaurants?: Restaurant[];
  dishes?: Dish[];
  clarifying?: boolean;
  mode?: string;
}

export interface GroupOrder {
  code: string;
  host_user_id: string;
  host_name: string;
  city: string;
  restaurant_id: string | null;
  restaurant_name: string | null;
  title: string;
  status: 'OPEN' | 'LOCKED' | 'PLACED';
  items: Array<{
    id: string;
    member_name: string;
    dish_id: string;
    dish_name: string;
    quantity: number;
    unit_price: number;
    line_total: number;
    veg_type: VegType;
    allergens: string[];
  }>;
  total: number;
  created_at: string;
}
