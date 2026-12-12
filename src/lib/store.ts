import {
  Category,
  Product,
  Order,
  PaymentStatus,
  Enquiry,
  SiteSettings,
  PromoCampaignConfig,
  BulkUploadHistoryEntry,
  ExchangeRateInfo,
  PosCurrency,
  PosPaymentMethod
} from '../types';
import { supabase, isSupabaseConfigured } from './supabase';
import { normalizeImageUrl } from './imageUtils';
import {
  isNonPersistentMediaUrl,
  normalizeMediaAssetUrl,
  normalizePromoCampaign
} from './promoUtils';

export const INITIAL_PROMO_CAMPAIGN: PromoCampaignConfig = {
  enabled: true,
  displayMode: 'image',
  mediaType: 'image',
  mediaUrl: '/images/hero/hero_beauty_cosmetics.jpg',
  imageUrl: '/images/hero/hero_beauty_cosmetics.jpg',
  videoUrl: '',
  posterUrl: '/images/hero/hero_beauty_cosmetics.jpg',
  desktopBehavior: 'autoplay_muted',
  mobileBehavior: 'autoplay_muted',
  title: 'NOVALUXE by Sennel',
  subtitle: 'Elevate your daily routine with curated cosmetics, skincare, and luxury fragrances in Monrovia.',
  ctaText: 'EXPLORE NOVALUXE',
  destinationPath: '/shop',
  frequency: 'once_per_session',
  startDate: '',
  endDate: ''
};

export const INITIAL_SETTINGS: SiteSettings = {
  businessName: 'NOVALUXE by Sennel',
  businessCategory: 'Cosmetics, beauty products, skincare, personal care, and everyday essentials',
  location: 'GSA Road, around the ELWA Roundabout, Monrovia, Liberia',
  email: 'sennelgroup@gmail.com',
  whatsapp: '+1 (605) 941-3997',
  whatsappRaw: '16059413997',
  phoneNumbers: ['+231 88 851 8375', '+231 88 611 7880'],
  currency: '$',
  deliveryFee: 3.0,
  pickupEnabled: true,
  announcementText: 'Welcome to NOVALUXE by Sennel • Monrovia, Liberia',
  announcementEnabled: true,
  heroHeadline: 'Your Beauty. Your Essentials. Your NOVALUXE.',
  heroSubtitle: 'Discover beauty, personal care, and everyday essentials thoughtfully brought together for your lifestyle.',
  heroImage: '/images/hero/hero_beauty_cosmetics.jpg',
  heroTextAlignment: 'left',
  exploreShopEyebrow: 'Shop the Collection',
  exploreShopTitle: 'Explore our Shop',
  exploreShopCount: 12,
  showBrandIntroSection: false,
  showCustomerFavouritesSection: false,
  productDisplayFont: 'jakarta',
  productImageFit: 'smart',
  instagramUrl: 'https://www.instagram.com/sennel_bbm/',
  tiktokUrl: 'https://www.tiktok.com/@sennel_bbm',
  facebookUrl: 'https://www.facebook.com/share/1FxYCCEbVe/?mibextid=wwXIfr',
  facebookHandle: '@Sennelbbm',
  googleMapsUrl: 'https://share.google/wPXu0vz8h6bwH9sBW',
  brandIntro:
    'At NOVALUXE, beauty and everyday essentials come together in one convenient shopping experience. Explore a thoughtful selection of products designed to complement your beauty, personal care, and everyday lifestyle.',
  aboutStory:
    'NOVALUXE by Sennel is a premier cosmetics, beauty, personal care, and everyday essentials retail business based in Monrovia, Liberia, located along GSA Road around the ELWA Roundabout. Founded with a commitment to effortless elegance and everyday self-care, we carefully curate quality cosmetics, nurturing skincare, alluring fragrances, and daily wellness essentials that elevate your routine.',
  mission:
    'To make beauty, personal care, and everyday essentials conveniently accessible through a thoughtful product selection and a customer-focused shopping experience.',
  vision:
    'To become a trusted and recognizable destination for beauty and everyday essentials, connecting customers with products that complement their lifestyles.',
  promoCampaign: INITIAL_PROMO_CAMPAIGN
};

export const INITIAL_CATEGORIES: Category[] = [
  {
    id: 'cat-skincare',
    name: 'Skincare',
    slug: 'skincare',
    description: 'Nourishing cleansers, serums, hydrating creams, and skin elixirs.',
    imageUrl: '/images/categories/skincare.jpg',
    isActive: true,
    displayOrder: 1,
    createdAt: '2026-01-01T00:00:00Z'
  },
  {
    id: 'cat-makeup',
    name: 'Makeup',
    slug: 'makeup',
    description: 'Satin lipsticks, luminous compacts, and vibrant cosmetic palettes.',
    imageUrl: '/images/categories/makeup.jpg',
    isActive: true,
    displayOrder: 2,
    createdAt: '2026-01-01T00:00:00Z'
  },
  {
    id: 'cat-fragrances',
    name: 'Fragrances',
    slug: 'fragrances',
    description: 'Captivating eau de parfums and signature scents crafted for lasting presence.',
    imageUrl: '/images/categories/fragrances.jpg',
    isActive: true,
    displayOrder: 3,
    createdAt: '2026-01-01T00:00:00Z'
  },
  {
    id: 'cat-bodycare',
    name: 'Body Care',
    slug: 'body-care',
    description: 'Ultra-rich botanical butters, nourishing oils, and silky body polishers.',
    imageUrl: '/images/categories/bodycare.jpg',
    isActive: true,
    displayOrder: 4,
    createdAt: '2026-01-01T00:00:00Z'
  },
  {
    id: 'cat-haircare',
    name: 'Hair Care',
    slug: 'hair-care',
    description: 'Moisture treatments, botanical scalp elixirs, and restorative oils.',
    imageUrl: '/images/categories/bodycare.jpg',
    isActive: true,
    displayOrder: 5,
    createdAt: '2026-01-01T00:00:00Z'
  },
  {
    id: 'cat-personalcare',
    name: 'Personal Care',
    slug: 'personal-care',
    description: 'Gentle daily cleansers, body washes, and refreshing hygiene essentials.',
    imageUrl: '/images/categories/bodycare.jpg',
    isActive: true,
    displayOrder: 6,
    createdAt: '2026-01-01T00:00:00Z'
  },
  {
    id: 'cat-essentials',
    name: 'Everyday Essentials',
    slug: 'everyday-essentials',
    description: 'Thoughtfully selected wellness, beauty tools, and daily staples.',
    imageUrl: '/images/hero/hero_beauty_cosmetics.jpg',
    isActive: true,
    displayOrder: 7,
    createdAt: '2026-01-01T00:00:00Z'
  }
];

export const INITIAL_PRODUCTS: Product[] = [
  {
    id: 'prod-avalon-eclat',
    name: 'Avalon Éclat Eau de Parfum',
    slug: 'avalon-eclat-eau-de-parfum',
    description:
      'A warm, luminous fragrance with delicate top notes of sparkling bergamot and golden amber, descending into smooth cedarwood and velvety vanilla. Handcrafted for unforgettable allure.',
    price: 65.0,
    currency: 'USD',
    categoryId: 'cat-fragrances',
    sku: 'NVL-FRG-001',
    stockQuantity: 18,
    isAvailable: true,
    isFeatured: true,
    isNewArrival: false,
    isBestSeller: true,
    images: ['/images/products/avalon_eclat.jpg'],
    variants: [
      { id: 'v1', productId: 'prod-avalon-eclat', variantName: 'Size', variantValue: '50ml EDP', priceAdjustment: 0, stockQuantity: 10 },
      { id: 'v2', productId: 'prod-avalon-eclat', variantName: 'Size', variantValue: '100ml EDP', priceAdjustment: 25, stockQuantity: 8 }
    ],
    createdAt: '2026-02-01T10:00:00Z',
    updatedAt: '2026-02-01T10:00:00Z'
  },
  {
    id: 'prod-flora-serum',
    name: 'Flora Botanical Hydrating Serum',
    slug: 'flora-botanical-hydrating-serum',
    description:
      'Infused with pure botanical elixir, multi-weight hyaluronic acid, and plant extracts. Restores natural skin barrier moisture, plumps fine lines, and imparts a dewy, youthful glow.',
    price: 34.0,
    currency: 'USD',
    categoryId: 'cat-skincare',
    sku: 'NVL-SKN-002',
    stockQuantity: 24,
    isAvailable: true,
    isFeatured: true,
    isNewArrival: true,
    isBestSeller: true,
    images: ['/images/products/flora_serum.jpg'],
    variants: [
      { id: 'v3', productId: 'prod-flora-serum', variantName: 'Size', variantValue: '30ml Dropper', priceAdjustment: 0, stockQuantity: 15 },
      { id: 'v4', productId: 'prod-flora-serum', variantName: 'Size', variantValue: '50ml Deluxe', priceAdjustment: 14, stockQuantity: 9 }
    ],
    createdAt: '2026-02-10T12:00:00Z',
    updatedAt: '2026-02-10T12:00:00Z'
  },
  {
    id: 'prod-flora-cream',
    name: 'Flora Jasmine & Ceramide Daily Cream',
    slug: 'flora-jasmine-ceramide-daily-cream',
    description:
      'Ultra-nourishing daily facial moisturizer formulated with restorative ceramides, jasmine essence, and squalane. Light on the skin with deep 24-hour hydration.',
    price: 28.0,
    currency: 'USD',
    categoryId: 'cat-skincare',
    sku: 'NVL-SKN-003',
    stockQuantity: 30,
    isAvailable: true,
    isFeatured: true,
    isNewArrival: false,
    isBestSeller: true,
    images: ['/images/products/flora_cream.jpg'],
    createdAt: '2026-01-15T09:00:00Z',
    updatedAt: '2026-01-15T09:00:00Z'
  },
  {
    id: 'prod-luxe-lipstick',
    name: 'Luxe Elixir Velvet Satin Lipstick',
    slug: 'luxe-elixir-velvet-satin-lipstick',
    description:
      'Rich, high-pigment satin formula encased in a weighted gold bullet. Glides smoothly across the lips with all-day comfortable wear and velvety botanical hydration.',
    price: 18.0,
    currency: 'USD',
    categoryId: 'cat-makeup',
    sku: 'NVL-MKP-004',
    stockQuantity: 42,
    isAvailable: true,
    isFeatured: true,
    isNewArrival: true,
    isBestSeller: false,
    images: ['/images/products/luxe_lipstick.jpg'],
    variants: [
      { id: 'v5', productId: 'prod-luxe-lipstick', variantName: 'Shade', variantValue: 'Deep Berry Velvet', priceAdjustment: 0, stockQuantity: 14 },
      { id: 'v6', productId: 'prod-luxe-lipstick', variantName: 'Shade', variantValue: 'Warm Spiced Nude', priceAdjustment: 0, stockQuantity: 16 },
      { id: 'v7', productId: 'prod-luxe-lipstick', variantName: 'Shade', variantValue: 'Monrovia Sunset Red', priceAdjustment: 0, stockQuantity: 12 }
    ],
    createdAt: '2026-02-20T11:00:00Z',
    updatedAt: '2026-02-20T11:00:00Z'
  },
  {
    id: 'prod-rosegold-palette',
    name: 'Celestial Rose Gold Eyeshadow Palette',
    slug: 'celestial-rose-gold-eyeshadow-palette',
    description:
      'An exquisite nine-pan collection of buttery mattes, molten metallics, and radiant rose gold foils. Blendable, non-creasing textures designed for daytime subtlety or sultry evening drama.',
    price: 32.0,
    currency: 'USD',
    categoryId: 'cat-makeup',
    sku: 'NVL-MKP-005',
    stockQuantity: 15,
    isAvailable: true,
    isFeatured: true,
    isNewArrival: false,
    isBestSeller: true,
    images: ['/images/products/rosegold_palette.jpg'],
    createdAt: '2026-01-20T14:30:00Z',
    updatedAt: '2026-01-20T14:30:00Z'
  },
  {
    id: 'prod-aura-eclipse',
    name: 'Aura Eclipse Intense Parfum',
    slug: 'aura-eclipse-intense-parfum',
    description:
      'A deeply sophisticated artisanal fragrance presented in a multifaceted crystal decanter with brushed gold cap. Notes of dark plum, smoky oud, iris root, and warm amber resin.',
    price: 75.0,
    currency: 'USD',
    categoryId: 'cat-fragrances',
    sku: 'NVL-FRG-006',
    stockQuantity: 12,
    isAvailable: true,
    isFeatured: true,
    isNewArrival: true,
    isBestSeller: false,
    images: ['/images/products/aura_eclipse.jpg'],
    variants: [
      { id: 'v8', productId: 'prod-aura-eclipse', variantName: 'Size', variantValue: '100ml Decanter', priceAdjustment: 0, stockQuantity: 12 }
    ],
    createdAt: '2026-03-01T10:00:00Z',
    updatedAt: '2026-03-01T10:00:00Z'
  },
  {
    id: 'prod-botanical-body-oil',
    name: 'Botanical Nourishment Organic Body Oil',
    slug: 'botanical-nourishment-organic-body-oil',
    description:
      'Cold-pressed golden jojoba, sea buckthorn, and sweet almond oil blended to lock in radiant suppleness. Leaves skin silky soft with zero greasy residue and a calming lavender undertone.',
    price: 24.0,
    currency: 'USD',
    categoryId: 'cat-bodycare',
    sku: 'NVL-BDY-007',
    stockQuantity: 28,
    isAvailable: true,
    isFeatured: false,
    isNewArrival: true,
    isBestSeller: true,
    images: ['/images/products/botanical_body_oil.jpg'],
    variants: [
      { id: 'v9', productId: 'prod-botanical-body-oil', variantName: 'Size', variantValue: '200ml Glass Pump', priceAdjustment: 0, stockQuantity: 28 }
    ],
    createdAt: '2026-02-15T08:00:00Z',
    updatedAt: '2026-02-15T08:00:00Z'
  },
  {
    id: 'prod-plant-petal-butter',
    name: 'Plant & Petal Ultra-Rich Shea Body Butter',
    slug: 'plant-petal-ultra-rich-shea-body-butter',
    description:
      'Whipped raw African shea butter enriched with sweet jasmine flower extracts and virgin coconut oil. Deeply melts into dry skin for long-lasting hydration and velvet texture.',
    price: 22.0,
    currency: 'USD',
    categoryId: 'cat-bodycare',
    sku: 'NVL-BDY-008',
    stockQuantity: 35,
    isAvailable: true,
    isFeatured: true,
    isNewArrival: false,
    isBestSeller: true,
    images: ['/images/products/plant_petal_butter.jpg'],
    createdAt: '2026-01-25T11:00:00Z',
    updatedAt: '2026-01-25T11:00:00Z'
  },
  {
    id: 'prod-luminous-compact',
    name: 'Luminous Silk Finishing Powder & Puff',
    slug: 'luminous-silk-finishing-powder-puff',
    description:
      'Micro-milled featherweight setting powder that gently blurs imperfections, eliminates excess shine, and delivers a radiant soft-focus finish that never cakes.',
    price: 21.0,
    currency: 'USD',
    categoryId: 'cat-makeup',
    sku: 'NVL-MKP-009',
    stockQuantity: 22,
    isAvailable: true,
    isFeatured: false,
    isNewArrival: false,
    isBestSeller: false,
    images: ['/images/products/luminous_compact.jpg'],
    createdAt: '2026-01-18T13:00:00Z',
    updatedAt: '2026-01-18T13:00:00Z'
  },
  {
    id: 'prod-herbal-hair-oil',
    name: 'Restorative Herbal Hair & Scalp Elixir',
    slug: 'restorative-herbal-hair-scalp-elixir',
    description:
      'Stimulating botanical scalp and hair therapy enriched with rosemary, castor oil, and peppermint essence. Strengthens roots, adds mirror shine, and promotes healthy hair growth.',
    price: 26.0,
    currency: 'USD',
    categoryId: 'cat-haircare',
    sku: 'NVL-HRC-010',
    stockQuantity: 19,
    isAvailable: true,
    isFeatured: false,
    isNewArrival: true,
    isBestSeller: false,
    images: ['/images/products/herbal_hair_oil.jpg'],
    createdAt: '2026-02-18T16:00:00Z',
    updatedAt: '2026-02-18T16:00:00Z'
  },
  {
    id: 'prod-gentle-cleanser',
    name: 'Gentle Purifying Facial Cleansing Gel',
    slug: 'gentle-purifying-facial-cleansing-gel',
    description:
      'Sulfate-free pH-balanced cleanser that washes away daily buildup and cosmetics without stripping the skin of moisture. Leaves skin refreshed, soft, and balanced.',
    price: 16.0,
    currency: 'USD',
    categoryId: 'cat-personalcare',
    sku: 'NVL-PER-011',
    stockQuantity: 40,
    isAvailable: true,
    isFeatured: false,
    isNewArrival: false,
    isBestSeller: false,
    images: ['/images/products/gentle_cleanser.jpg'],
    createdAt: '2026-01-10T10:00:00Z',
    updatedAt: '2026-01-10T10:00:00Z'
  },
  {
    id: 'prod-hydrating-mist',
    name: 'Daily Moisture Rosewater Balance Mist',
    slug: 'daily-moisture-rosewater-balance-mist',
    description:
      'Everyday hydration mist with pure damask rose distillate, aloe vera, and glycerin. Perfect for a refreshing pick-me-up throughout the day or to set makeup effortlessly.',
    price: 15.0,
    currency: 'USD',
    categoryId: 'cat-essentials',
    sku: 'NVL-ESS-012',
    stockQuantity: 30,
    isAvailable: true,
    isFeatured: false,
    isNewArrival: false,
    isBestSeller: true,
    images: ['/images/products/hydrating_mist.jpg'],
    createdAt: '2026-01-08T09:00:00Z',
    updatedAt: '2026-01-08T09:00:00Z'
  }
];

export const INITIAL_ORDERS: Order[] = [
  {
    id: 'ord-1001',
    orderReference: 'NVL-2026-7841',
    customerName: 'Fatima Kamara',
    customerPhone: '+231 88 542 1920',
    customerEmail: 'fatima.k@example.com',
    deliveryLocation: 'Sinkor, 12th Street',
    deliveryAddress: 'Beachside Villa Apt 4B, Sinkor, Monrovia',
    deliveryMethod: 'Delivery',
    deliveryFee: 3.0,
    subtotal: 99.0,
    totalAmount: 102.0,
    currency: '$',
    orderStatus: 'Confirmed',
    paymentStatus: 'Pending Verification',
    customerNotes: 'Please call when arriving at the gate.',
    items: [
      {
        id: 'item-1',
        orderId: 'ord-1001',
        productId: 'prod-avalon-eclat',
        productName: 'Avalon Éclat Eau de Parfum',
        selectedVariant: '50ml EDP',
        quantity: 1,
        unitPrice: 65.0,
        subtotal: 65.0,
        imageUrl: '/images/products/avalon_eclat.jpg'
      },
      {
        id: 'item-2',
        orderId: 'ord-1001',
        productId: 'prod-flora-serum',
        productName: 'Flora Botanical Hydrating Serum',
        selectedVariant: '30ml Dropper',
        quantity: 1,
        unitPrice: 34.0,
        subtotal: 34.0,
        imageUrl: '/images/products/flora_serum.jpg'
      }
    ],
    createdAt: '2026-03-02T14:20:00Z',
    updatedAt: '2026-03-02T15:10:00Z'
  },
  {
    id: 'ord-1002',
    orderReference: 'NVL-2026-9214',
    customerName: 'Marcus Dennis',
    customerPhone: '+231 77 623 8812',
    deliveryLocation: 'ELWA Roundabout / GSA Road',
    deliveryAddress: 'Direct Store Pickup at NOVALUXE counter',
    deliveryMethod: 'Pickup',
    deliveryFee: 0.0,
    subtotal: 50.0,
    totalAmount: 50.0,
    currency: '$',
    orderStatus: 'Ready for Pickup',
    paymentStatus: 'Paid',
    customerNotes: 'Will pickup in the afternoon around 3 PM.',
    items: [
      {
        id: 'item-3',
        orderId: 'ord-1002',
        productId: 'prod-flora-cream',
        productName: 'Flora Jasmine & Ceramide Daily Cream',
        quantity: 1,
        unitPrice: 28.0,
        subtotal: 28.0,
        imageUrl: '/images/products/flora_cream.jpg'
      },
      {
        id: 'item-4',
        orderId: 'ord-1002',
        productId: 'prod-plant-petal-butter',
        productName: 'Plant & Petal Ultra-Rich Shea Body Butter',
        quantity: 1,
        unitPrice: 22.0,
        subtotal: 22.0,
        imageUrl: '/images/products/plant_petal_butter.jpg'
      }
    ],
    createdAt: '2026-03-03T09:45:00Z',
    updatedAt: '2026-03-03T11:00:00Z'
  }
];

export const INITIAL_ENQUIRIES: Enquiry[] = [
  {
    id: 'enq-1',
    fullName: 'Clarice Cooper',
    phone: '+231 88 123 4567',
    email: 'ccooper@example.com',
    subject: 'Bulk cosmetics order enquiry',
    message: 'Hello NOVALUXE team, do you offer bridal makeup packages or wholesale rates for event gift bags?',
    status: 'New',
    createdAt: '2026-03-01T16:15:00Z'
  }
];

// Local Repository Manager
const STORAGE_KEYS = {
  PRODUCTS: 'novaluxe_products_v1',
  CATEGORIES: 'novaluxe_categories_v1',
  ORDERS: 'novaluxe_orders_v1',
  ENQUIRIES: 'novaluxe_enquiries_v1',
  SETTINGS: 'novaluxe_settings_v1',
  BULK_HISTORY: 'novaluxe_bulk_upload_history_v1'
};

class StoreRepository {
  private get<T>(key: string, fallback: T): T {
    try {
      const data = localStorage.getItem(key);
      return data ? JSON.parse(data) : fallback;
    } catch {
      return fallback;
    }
  }

  private set<T>(key: string, value: T): void {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {
      console.warn('LocalStorage save error:', e);
    }
  }

  private async readIndividualStaffJwt(forceRefresh = false): Promise<string | null> {
    if (supabase && isSupabaseConfigured) {
      try {
        const { data } = await supabase.auth.getSession();
        const session = data.session;
        const nowSec = Math.floor(Date.now() / 1000);
        const isExpiringSoon =
          !session?.access_token ||
          (typeof session.expires_at === 'number' && session.expires_at <= nowSec + 90);

        if (forceRefresh || isExpiringSoon) {
          const { data: refreshed, error } = await supabase.auth.refreshSession();
          if (!error && refreshed.session?.access_token) {
            return refreshed.session.access_token;
          }
          if (
            !forceRefresh &&
            session?.access_token &&
            typeof session.expires_at === 'number' &&
            session.expires_at > nowSec + 5
          ) {
            return session.access_token;
          }
          return null;
        }

        return session.access_token;
      } catch {}
    }
    return null;
  }

  private async hasVerifiedDirectSupabaseAdmin(): Promise<boolean> {
    if (!supabase || !isSupabaseConfigured) return false;
    try {
      const { data } = await supabase.auth.getSession();
      const userId = data.session?.user?.id;
      if (!userId) return false;
      const { data: profile, error } = await supabase
        .from('admin_profiles')
        .select('role, is_active')
        .eq('user_id', userId)
        .maybeSingle();
      return Boolean(
        !error &&
          profile &&
          profile.is_active === true &&
          (profile.role === 'admin' || profile.role === 'super_admin' || profile.role === 'manager')
      );
    } catch {
      return false;
    }
  }

  private async persistViaAdminApi<T = any>(
    action: string,
    data: Record<string, any>
  ): Promise<T> {
    const token = await this.readIndividualStaffJwt();

    if (!token) {
      throw new Error(
        'Individual Supabase Auth staff sign-in is required for audited administrative write operations.'
      );
    }

    const res = await fetch('/api/admin/persist', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ action, data })
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json?.success) {
      throw new Error(json?.error || `Failed to persist '${action}' to Supabase (${res.status}).`);
    }
    return json as T;
  }

  // Settings
  getSettings(): SiteSettings {
    const raw = this.get<SiteSettings>(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    return {
      ...INITIAL_SETTINGS,
      ...raw,
      heroImage: normalizeImageUrl(raw.heroImage, '/images/hero/hero_beauty_cosmetics.jpg'),
      promoCampaign: normalizePromoCampaign(raw.promoCampaign, INITIAL_PROMO_CAMPAIGN)
    };
  }

  async syncSettingsFromSupabase(): Promise<SiteSettings | null> {
    if (!supabase || !isSupabaseConfigured) return null;
    try {
      const { data, error } = await supabase
        .from('site_settings')
        .select('setting_value')
        .eq('setting_key', 'general_config')
        .maybeSingle();

      if (error || !data?.setting_value) {
        return null;
      }

      const remote = data.setting_value as Partial<SiteSettings>;
      const merged: SiteSettings = {
        ...INITIAL_SETTINGS,
        ...remote,
        heroImage: normalizeMediaAssetUrl(remote.heroImage, '/images/hero/hero_beauty_cosmetics.jpg'),
        promoCampaign: normalizePromoCampaign(remote.promoCampaign, INITIAL_PROMO_CAMPAIGN)
      };

      this.set(STORAGE_KEYS.SETTINGS, merged);
      return merged;
    } catch {
      return null;
    }
  }

  async updateSettingsAsync(settings: Partial<SiteSettings>): Promise<SiteSettings> {
    const current = this.getSettings();
    const nextPromo = settings.promoCampaign
      ? normalizePromoCampaign(
          { ...current.promoCampaign, ...settings.promoCampaign },
          INITIAL_PROMO_CAMPAIGN
        )
      : normalizePromoCampaign(current.promoCampaign, INITIAL_PROMO_CAMPAIGN);

    const updated: SiteSettings = {
      ...current,
      ...settings,
      heroImage: normalizeMediaAssetUrl(
        settings.heroImage ?? current.heroImage,
        '/images/hero/hero_beauty_cosmetics.jpg'
      ),
      promoCampaign: nextPromo
    };

    if (
      isNonPersistentMediaUrl(updated.heroImage) ||
      isNonPersistentMediaUrl(updated.promoCampaign.mediaUrl) ||
      isNonPersistentMediaUrl(updated.promoCampaign.imageUrl) ||
      isNonPersistentMediaUrl(updated.promoCampaign.videoUrl) ||
      isNonPersistentMediaUrl(updated.promoCampaign.posterUrl)
    ) {
      throw new Error(
        'Cannot publish temporary browser URLs (blob/data). Upload media to Supabase Storage first.'
      );
    }

    if (supabase && isSupabaseConfigured) {
      const canDirectWrite = await this.hasVerifiedDirectSupabaseAdmin();
      let persistedDirect = false;
      let directError: string | null = null;

      if (canDirectWrite) {
        const { error } = await supabase
          .from('site_settings')
          .upsert(
            {
              setting_key: 'general_config',
              setting_value: updated
            },
            { onConflict: 'setting_key' }
          );
        if (!error) {
          persistedDirect = true;
          const fxChanged =
            (settings.usdToLrdRate !== undefined && Number(settings.usdToLrdRate) !== Number(current.usdToLrdRate)) ||
            (settings.lrdRoundingStep !== undefined && Number(settings.lrdRoundingStep) !== Number(current.lrdRoundingStep ?? 5));
          if (fxChanged && typeof updated.usdToLrdRate === 'number' && updated.usdToLrdRate > 0) {
            await this.saveExchangeRateAsync({
              rate: updated.usdToLrdRate,
              lrdRoundingStep: updated.lrdRoundingStep || 5,
              notes: 'Updated via Business Settings'
            }).catch(() => {});
          }
        } else {
          directError = error.message;
        }
      }

      if (!persistedDirect) {
        try {
          await this.persistViaAdminApi('save_settings', { settings: updated });
        } catch (apiErr: any) {
          throw new Error(
            directError
              ? `${directError} — Server fallback failed: ${apiErr?.message || 'Unable to save settings.'}`
              : apiErr?.message || 'Unable to save settings to Supabase.'
          );
        }
      }
    }

    this.set(STORAGE_KEYS.SETTINGS, updated);
    return updated;
  }

  // Categories
  getCategories(): Category[] {
    const raw = this.get<Category[]>(STORAGE_KEYS.CATEGORIES, INITIAL_CATEGORIES);
    return raw.map(c => ({
      ...c,
      imageUrl: normalizeImageUrl(c.imageUrl, '/images/categories/skincare.jpg')
    }));
  }

  async saveCategoryAsync(cat: Category): Promise<Category> {
    if (isNonPersistentMediaUrl(cat.imageUrl)) {
      throw new Error('Category image must be uploaded to Supabase Storage before saving.');
    }

    const toSave: Category = {
      ...cat,
      name: cat.name.trim(),
      slug:
        cat.slug.trim() ||
        cat.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, ''),
      description: (cat.description || '').trim(),
      imageUrl: normalizeMediaAssetUrl(cat.imageUrl, '/images/categories/skincare.jpg')
    };

    if (supabase && isSupabaseConfigured) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(toSave.id);
      const dbPayload: Record<string, any> = {
        name: toSave.name,
        slug: toSave.slug,
        description: toSave.description,
        image_url: toSave.imageUrl,
        is_active: toSave.isActive,
        display_order: toSave.displayOrder
      };
      if (isUuid) {
        dbPayload.id = toSave.id;
      }

      const canDirectWrite = await this.hasVerifiedDirectSupabaseAdmin();
      let persistedRow: any = null;
      let directError: string | null = null;

      if (canDirectWrite) {
        const { data, error } = await supabase
          .from('categories')
          .upsert(dbPayload, { onConflict: isUuid ? 'id' : 'slug' })
          .select('*')
          .single();
        if (!error && data) {
          persistedRow = data;
        } else if (error) {
          directError = error.message;
        }
      }

      if (!persistedRow) {
        try {
          const apiRes = await this.persistViaAdminApi<{ category?: any }>('save_category', {
            category: {
              ...toSave,
              id: isUuid ? toSave.id : undefined
            }
          });
          persistedRow = apiRes?.category || null;
        } catch (apiErr: any) {
          throw new Error(
            directError
              ? `${directError} — Server fallback failed: ${apiErr?.message || 'Unable to save category.'}`
              : apiErr?.message || 'Unable to save category to Supabase.'
          );
        }
      }

      if (persistedRow?.id) {
        toSave.id = persistedRow.id;
        toSave.createdAt = persistedRow.created_at || toSave.createdAt;
      }
    }

    const list = this.getCategories();
    const index = list.findIndex(c => c.id === cat.id || c.id === toSave.id || c.slug === toSave.slug);
    if (index >= 0) {
      list[index] = toSave;
    } else {
      list.push(toSave);
    }
    this.set(STORAGE_KEYS.CATEGORIES, list);
    return toSave;
  }

  async deleteCategoryAsync(id: string): Promise<void> {
    const existing = this.getCategories().find(c => c.id === id);

    if (supabase && isSupabaseConfigured) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      const canDirectWrite = await this.hasVerifiedDirectSupabaseAdmin();
      let deletedDirect = false;
      let directError: string | null = null;

      if (canDirectWrite) {
        const query = isUuid
          ? supabase.from('categories').delete().eq('id', id)
          : supabase.from('categories').delete().eq('slug', existing?.slug || id);
        const { error } = await query;
        if (!error) {
          deletedDirect = true;
        } else {
          directError = error.message;
        }
      }

      if (!deletedDirect) {
        try {
          await this.persistViaAdminApi('delete_category', {
            id: isUuid ? id : undefined,
            slug: existing?.slug || (isUuid ? '' : id)
          });
        } catch (apiErr: any) {
          throw new Error(
            directError
              ? `${directError} — Server fallback failed: ${apiErr?.message || 'Unable to delete category.'}`
              : apiErr?.message || 'Unable to delete category from Supabase.'
          );
        }
      }
    }

    const list = this.getCategories().filter(c => c.id !== id);
    this.set(STORAGE_KEYS.CATEGORIES, list);
  }

  // Products
  getProducts(): Product[] {
    const raw = this.get<Product[]>(STORAGE_KEYS.PRODUCTS, INITIAL_PRODUCTS);
    return raw.map(p => ({
      ...p,
      images:
        p.images && p.images.length > 0
          ? p.images.map(img => normalizeImageUrl(img, '/images/products/avalon_eclat.jpg'))
          : ['/images/products/avalon_eclat.jpg']
    }));
  }

  getProductById(id: string): Product | undefined {
    return this.getProducts().find(p => p.id === id || p.slug === id);
  }

  async saveProductAsync(prod: Product): Promise<Product> {
    if (Array.isArray(prod.images) && prod.images.some(img => isNonPersistentMediaUrl(img))) {
      throw new Error('Product images must be uploaded to Supabase Storage before saving.');
    }

    const now = new Date().toISOString();
    const toSave: Product = {
      ...prod,
      slug:
        prod.slug ||
        `${prod.name
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')}-${Date.now().toString().slice(-4)}`,
      images: (prod.images || []).filter(Boolean).map(img => normalizeMediaAssetUrl(img)),
      updatedAt: now,
      createdAt: prod.createdAt || now
    };

    const categories = this.getCategories();
    const matchedCat = categories.find(c => c.id === toSave.categoryId);

    if (supabase && isSupabaseConfigured) {
      const isUuidProd = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(toSave.id);
      const isUuidCat = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(toSave.categoryId);

      let resolvedCategoryId = isUuidCat ? toSave.categoryId : '';
      if (!resolvedCategoryId && matchedCat?.slug) {
        const { data: catRow } = await supabase
          .from('categories')
          .select('id')
          .eq('slug', matchedCat.slug)
          .maybeSingle();
        if (catRow?.id) {
          resolvedCategoryId = catRow.id;
          toSave.categoryId = catRow.id;
        }
      }

      const canDirectWrite = await this.hasVerifiedDirectSupabaseAdmin();
      let persistedProductRow: any = null;
      let directError: string | null = null;

      if (canDirectWrite) {
        const { data, error } = await supabase.rpc('save_product_with_images', {
          p_id: isUuidProd ? toSave.id : null,
          p_name: toSave.name,
          p_slug: toSave.slug,
          p_description: toSave.description,
          p_price: toSave.price,
          p_currency: toSave.currency || 'USD',
          p_category_id: resolvedCategoryId || null,
          p_category_slug: matchedCat?.slug || null,
          p_sku: toSave.sku || '',
          p_barcode: toSave.barcode || null,
          p_stock_quantity: toSave.stockQuantity,
          p_is_available: toSave.isAvailable,
          p_is_featured: toSave.isFeatured,
          p_is_new_arrival: toSave.isNewArrival,
          p_is_best_seller: toSave.isBestSeller,
          p_brand: toSave.brand || null,
          p_product_type: toSave.productType || null,
          p_size_or_volume: toSave.sizeOrVolume || null,
          p_specifications: toSave.specifications || null,
          p_key_ingredients: toSave.keyIngredients || [],
          p_features: toSave.features || [],
          p_tags: toSave.tags || [],
          p_images: toSave.images
        });

        if (!error && data?.id) {
          persistedProductRow = data;
        } else if (error) {
          directError = error.message;
        }
      }

      if (!persistedProductRow) {
        try {
          const apiRes = await this.persistViaAdminApi<{ product?: any }>('save_product', {
            product: {
              ...toSave,
              id: isUuidProd ? toSave.id : undefined,
              categoryId: resolvedCategoryId || undefined,
              categorySlug: matchedCat?.slug || ''
            }
          });
          persistedProductRow = apiRes?.product || null;
        } catch (apiErr: any) {
          throw new Error(
            directError
              ? `${directError} — Server fallback failed: ${apiErr?.message || 'Unable to save product.'}`
              : apiErr?.message || 'Unable to save product to Supabase.'
          );
        }
      }

      if (persistedProductRow?.id) {
        toSave.id = persistedProductRow.id;
        if (persistedProductRow.category_id) {
          toSave.categoryId = persistedProductRow.category_id;
        }
        if (typeof persistedProductRow.stock_quantity === 'number') {
          toSave.stockQuantity = Number(persistedProductRow.stock_quantity);
        }
        if (Array.isArray(persistedProductRow.images) && persistedProductRow.images.length > 0) {
          toSave.images = persistedProductRow.images;
        }
        toSave.createdAt = persistedProductRow.created_at || toSave.createdAt;
        toSave.updatedAt = persistedProductRow.updated_at || toSave.updatedAt;
      }
    }

    const list = this.getProducts();
    const index = list.findIndex(p => p.id === prod.id || p.id === toSave.id || p.slug === toSave.slug);
    if (index >= 0) {
      list[index] = toSave;
    } else {
      list.unshift(toSave);
    }
    this.set(STORAGE_KEYS.PRODUCTS, list);
    return toSave;
  }

  async deleteProductAsync(id: string): Promise<void> {
    const existing = this.getProducts().find(p => p.id === id);

    if (supabase && isSupabaseConfigured) {
      const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
      const canDirectWrite = await this.hasVerifiedDirectSupabaseAdmin();
      let deletedDirect = false;
      let directError: string | null = null;

      if (canDirectWrite) {
        const query = isUuid
          ? supabase.from('products').delete().eq('id', id)
          : supabase.from('products').delete().eq('slug', existing?.slug || id);
        const { error } = await query;
        if (!error) {
          deletedDirect = true;
        } else {
          directError = error.message;
        }
      }

      if (!deletedDirect) {
        try {
          await this.persistViaAdminApi('delete_product', {
            id: isUuid ? id : undefined,
            slug: existing?.slug || (isUuid ? '' : id)
          });
        } catch (apiErr: any) {
          throw new Error(
            directError
              ? `${directError} — Server fallback failed: ${apiErr?.message || 'Unable to delete product.'}`
              : apiErr?.message || 'Unable to delete product from Supabase.'
          );
        }
      }
    }

    const list = this.getProducts().filter(p => p.id !== id);
    this.set(STORAGE_KEYS.PRODUCTS, list);
  }

  // Bulk Upload History
  getBulkUploadHistory(): BulkUploadHistoryEntry[] {
    return this.get<BulkUploadHistoryEntry[]>(STORAGE_KEYS.BULK_HISTORY, []);
  }

  addBulkUploadHistory(entry: BulkUploadHistoryEntry): BulkUploadHistoryEntry[] {
    const list = this.getBulkUploadHistory();
    const updated = [entry, ...list].slice(0, 50);
    this.set(STORAGE_KEYS.BULK_HISTORY, updated);

    if (supabase) {
      Promise.resolve(
        supabase.from('bulk_upload_history').insert({
          uploaded_count: entry.uploadedCount,
          processed_count: entry.processedCount,
          awaiting_review_count: entry.awaitingReviewCount,
          saved_count: entry.savedCount,
          failed_count: entry.failedCount,
          notes: entry.notes || null
        })
      ).catch(() => {});
    }

    return updated;
  }

  updateBulkUploadHistoryEntry(id: string, patch: Partial<BulkUploadHistoryEntry>): BulkUploadHistoryEntry[] {
    const list = this.getBulkUploadHistory();
    const next = list.map(item => (item.id === id ? { ...item, ...patch } : item));
    this.set(STORAGE_KEYS.BULK_HISTORY, next);
    return next;
  }

  async fetchBulkUploadHistoryFromSupabase(): Promise<BulkUploadHistoryEntry[]> {
    const localList = this.getBulkUploadHistory();
    if (!supabase) return localList;
    try {
      const { data, error } = await supabase
        .from('bulk_upload_history')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data)) {
        const mapped: BulkUploadHistoryEntry[] = data.map((row: any) => ({
          id: row.id,
          createdAt: row.created_at,
          uploadedCount: Number(row.uploaded_count || 0),
          processedCount: Number(row.processed_count || 0),
          awaitingReviewCount: Number(row.awaiting_review_count || 0),
          savedCount: Number(row.saved_count || 0),
          failedCount: Number(row.failed_count || 0),
          notes: row.notes || undefined
        }));
        this.set(STORAGE_KEYS.BULK_HISTORY, mapped);
        return mapped;
      }
    } catch {
      // Fall back to local history when offline or unauthenticated in Supabase Auth
    }
    return localList;
  }

  // Catalog Hydration from Supabase (public read)
  async syncCatalogFromSupabase(): Promise<{ categories?: Category[]; products?: Product[] }> {
    if (!supabase) return {};
    try {
      const [catRes, prodRes] = await Promise.all([
        supabase
          .from('categories')
          .select('*')
          .eq('is_active', true)
          .order('display_order', { ascending: true }),
        supabase
          .from('products')
          .select('*, product_images(*), product_variants(*)')
          .order('created_at', { ascending: false })
      ]);

      const result: { categories?: Category[]; products?: Product[] } = {};

      if (!catRes.error && Array.isArray(catRes.data)) {
        const mappedCats: Category[] = catRes.data.map((row: any) => ({
          id: row.id,
          name: row.name,
          slug: row.slug,
          description: row.description || '',
          imageUrl: normalizeImageUrl(row.image_url, '/images/categories/skincare.jpg'),
          isActive: Boolean(row.is_active ?? true),
          displayOrder: Number(row.display_order || 0),
          createdAt: row.created_at || new Date().toISOString()
        }));
        this.set(STORAGE_KEYS.CATEGORIES, mappedCats);
        result.categories = mappedCats;
      }

      if (!prodRes.error && Array.isArray(prodRes.data)) {
        const mappedProds: Product[] = prodRes.data.map((row: any) => {
          const imgs = Array.isArray(row.product_images)
            ? [...row.product_images]
                .sort((a: any, b: any) => Number(a.display_order || 0) - Number(b.display_order || 0))
                .map((img: any) => normalizeImageUrl(img.image_url, '/images/products/avalon_eclat.jpg'))
            : [];

          const variants = Array.isArray(row.product_variants)
            ? row.product_variants.map((v: any) => ({
                id: v.id,
                productId: v.product_id || row.id,
                variantName: v.variant_name,
                variantValue: v.variant_value,
                priceAdjustment: Number(v.price_adjustment || 0),
                stockQuantity: Number(v.stock_quantity || 0),
                sku: v.sku || undefined,
                barcode: v.barcode || undefined
              }))
            : undefined;

          return {
            id: row.id,
            name: row.name,
            slug: row.slug,
            description: row.description || '',
            price: Number(row.price || 0),
            currency: row.currency || 'USD',
            categoryId: row.category_id || '',
            sku: row.sku || '',
            barcode: row.barcode || undefined,
            stockQuantity: Number(row.stock_quantity || 0),
            isAvailable: Boolean(row.is_available ?? true),
            isFeatured: Boolean(row.is_featured ?? false),
            isNewArrival: Boolean(row.is_new_arrival ?? false),
            isBestSeller: Boolean(row.is_best_seller ?? false),
            images: imgs.length > 0 ? imgs : ['/images/products/avalon_eclat.jpg'],
            variants: variants && variants.length > 0 ? variants : undefined,
            brand: row.brand || undefined,
            productType: row.product_type || undefined,
            sizeOrVolume: row.size_or_volume || undefined,
            specifications: row.specifications || undefined,
            keyIngredients: Array.isArray(row.key_ingredients) ? row.key_ingredients : undefined,
            features: Array.isArray(row.features) ? row.features : undefined,
            tags: Array.isArray(row.tags) ? row.tags : undefined,
            createdAt: row.created_at || new Date().toISOString(),
            updatedAt: row.updated_at || row.created_at || new Date().toISOString()
          };
        });
        this.set(STORAGE_KEYS.PRODUCTS, mappedProds);
        result.products = mappedProds;
      }

      return result;
    } catch {
      return {};
    }
  }

  // Orders
  getOrders(): Order[] {
    const raw = this.get<Order[]>(STORAGE_KEYS.ORDERS, INITIAL_ORDERS);
    return raw.map(o => ({
      ...o,
      items: o.items.map(item => ({
        ...item,
        imageUrl: item.imageUrl ? normalizeImageUrl(item.imageUrl, '/images/products/avalon_eclat.jpg') : undefined
      }))
    }));
  }

  getOrder(refOrId: string): Order | undefined {
    return this.getOrders().find(o => o.id === refOrId || o.orderReference === refOrId);
  }

  recordConfirmedOrderLocally(confirmedOrder: Order): Order {
    const orders = this.getOrders();
    const existingIdx = orders.findIndex(o => o.orderReference === confirmedOrder.orderReference);
    if (existingIdx >= 0) {
      orders[existingIdx] = confirmedOrder;
    } else {
      orders.unshift(confirmedOrder);
    }
    this.set(STORAGE_KEYS.ORDERS, orders);

    const products = this.getProducts();
    for (const item of confirmedOrder.items) {
      const pIdx = products.findIndex(p => p.id === item.productId || p.name === item.productName);
      if (pIdx >= 0) {
        const prod = products[pIdx];
        if (Array.isArray(prod.variants) && prod.variants.length > 0) {
          if (item.variantId) {
            prod.variants = prod.variants.map(v =>
              v.id === item.variantId
                ? { ...v, stockQuantity: Math.max(0, v.stockQuantity - item.quantity) }
                : v
            );
          }
          prod.stockQuantity = prod.variants.reduce((sum, v) => sum + Math.max(0, v.stockQuantity), 0);
        } else {
          prod.stockQuantity = Math.max(0, prod.stockQuantity - item.quantity);
        }
      }
    }
    this.set(STORAGE_KEYS.PRODUCTS, products);

    return confirmedOrder;
  }

  async submitCheckoutOrder(payload: {
    customerName: string;
    customerPhone: string;
    customerEmail?: string;
    deliveryLocation: string;
    deliveryAddress: string;
    deliveryMethod: 'Delivery' | 'Pickup';
    customerNotes?: string;
    clientRequestId: string;
    items: Array<{
      productId: string;
      slug: string;
      variantId?: string;
      variantName?: string;
      variantValue?: string;
      quantity: number;
      imageUrl?: string;
    }>;
  }): Promise<Order> {
    const res = await fetch('/api/orders/checkout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        customerEmail: payload.customerEmail,
        deliveryLocation: payload.deliveryLocation,
        deliveryAddress: payload.deliveryAddress,
        deliveryMethod: payload.deliveryMethod,
        customerNotes: payload.customerNotes,
        clientRequestId: payload.clientRequestId,
        items: payload.items.map(i => ({
          productId: i.productId,
          slug: i.slug,
          variantId: i.variantId,
          variantName: i.variantName,
          variantValue: i.variantValue,
          quantity: i.quantity
        }))
      })
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.success || !data?.order) {
      throw new Error(data?.error || 'Unable to process your order. Please review your bag and try again.');
    }

    const imageByProductId = new Map<string, string>();
    for (const reqItem of payload.items) {
      if (reqItem.productId && reqItem.imageUrl) {
        imageByProductId.set(reqItem.productId, reqItem.imageUrl);
      }
    }

    const confirmedOrder: Order = {
      id: data.order.id,
      orderReference: data.order.orderReference,
      customerId: data.order.customerId,
      customerName: data.order.customerName,
      customerPhone: data.order.customerPhone,
      customerEmail: data.order.customerEmail || undefined,
      deliveryLocation: data.order.deliveryLocation,
      deliveryAddress: data.order.deliveryAddress,
      deliveryMethod: data.order.deliveryMethod,
      deliveryFee: Number(data.order.deliveryFee || 0),
      subtotal: Number(data.order.subtotal || 0),
      totalAmount: Number(data.order.totalAmount || 0),
      currency: data.order.currency || '$',
      orderStatus: data.order.orderStatus || 'Confirmed',
      paymentStatus: data.order.paymentStatus || 'Pending Verification',
      customerNotes: data.order.customerNotes || undefined,
      items: Array.isArray(data.order.items)
        ? data.order.items.map((item: any) => ({
            id: item.id,
            orderId: item.orderId || data.order.id,
            productId: item.productId || '',
            productName: item.productName,
            selectedVariant: item.selectedVariant || undefined,
            quantity: Number(item.quantity || 1),
            unitPrice: Number(item.unitPrice || 0),
            subtotal: Number(item.subtotal || 0),
            imageUrl: imageByProductId.get(item.productId) || undefined
          }))
        : [],
      createdAt: data.order.createdAt || new Date().toISOString(),
      updatedAt: data.order.updatedAt || new Date().toISOString()
    };

    return this.recordConfirmedOrderLocally(confirmedOrder);
  }

  async lookupOrderByReference(orderReference: string, customerPhone: string): Promise<Order | null> {
    const cleanRef = orderReference.trim().toUpperCase();
    const cleanDigits = customerPhone.replace(/\D/g, '');
    if (cleanRef.length < 6 || cleanDigits.length < 7) return null;

    const res = await fetch('/api/orders/lookup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        orderReference: cleanRef,
        customerPhone: customerPhone.trim()
      })
    });

    const data = await res.json().catch(() => ({}));

    if (res.status === 429) {
      throw new Error(data?.error || 'Too many lookup attempts. Please wait and try again later.');
    }

    if (res.status >= 500) {
      throw new Error(
        data?.error || 'Order tracking service is temporarily unavailable. Please try again shortly.'
      );
    }

    if (res.ok && data?.success && data?.order) {
      return {
        id: data.order.orderReference,
        orderReference: data.order.orderReference,
        customerName: 'Verified Customer',
        customerPhone: 'Protected',
        deliveryLocation: data.order.deliveryLocation,
        deliveryAddress: 'Protected until courier dispatch',
        deliveryMethod: data.order.deliveryMethod,
        deliveryFee: Number(data.order.deliveryFee || 0),
        subtotal: Number(data.order.subtotal || 0),
        totalAmount: Number(data.order.totalAmount || 0),
        currency: data.order.currency || '$',
        orderStatus: data.order.orderStatus,
        paymentStatus: data.order.paymentStatus,
        items: Array.isArray(data.order.items)
          ? data.order.items.map((item: any, idx: number) => ({
              id: `track-item-${idx}`,
              orderId: data.order.orderReference,
              productId: '',
              productName: item.productName,
              selectedVariant: item.selectedVariant || undefined,
              quantity: Number(item.quantity || 1),
              unitPrice: Number(item.unitPrice || 0),
              subtotal: Number(item.subtotal || 0)
            }))
          : [],
        createdAt: data.order.createdAt,
        updatedAt: data.order.updatedAt
      };
    }

    return null;
  }

  private mapOrderRow(row: any): Order {
    return {
      id: row.id,
      orderReference: row.order_reference ?? row.orderReference,
      customerId: (row.customer_id ?? row.customerId) || undefined,
      customerName: row.customer_name ?? row.customerName ?? 'Walk-In Customer',
      customerPhone: row.customer_phone ?? row.customerPhone ?? '',
      customerEmail: (row.customer_email ?? row.customerEmail) || undefined,
      deliveryLocation: row.delivery_location ?? row.deliveryLocation ?? 'Store Counter (ELWA Roundabout)',
      deliveryAddress:
        row.delivery_address ??
        row.deliveryAddress ??
        'NOVALUXE by Sennel Store Counter, GSA Road near ELWA Roundabout, Monrovia',
      deliveryMethod: row.delivery_method ?? row.deliveryMethod ?? 'In-Store',
      deliveryFee: Number(row.delivery_fee ?? row.deliveryFee ?? 0),
      subtotal: Number(row.subtotal ?? 0),
      totalAmount: Number(row.total_amount ?? row.totalAmount ?? 0),
      currency: row.currency || '$',
      orderStatus: row.order_status ?? row.orderStatus ?? 'Confirmed',
      paymentStatus: row.payment_status ?? row.paymentStatus ?? 'Pending Verification',
      salesChannel: (row.sales_channel ?? row.salesChannel) || 'online',
      staffUserId: (row.staff_user_id ?? row.staffUserId) || undefined,
      staffEmail: (row.staff_email ?? row.staffEmail) || undefined,
      staffName: (row.staff_name ?? row.staffName) || undefined,
      paymentMethod: (row.payment_method ?? row.paymentMethod) || undefined,
      paymentReference: (row.payment_reference ?? row.paymentReference) || undefined,
      discountAmount:
        row.discount_amount !== undefined || row.discountAmount !== undefined
          ? Number(row.discount_amount ?? row.discountAmount ?? 0)
          : undefined,
      discountReason: (row.discount_reason ?? row.discountReason) || undefined,
      exchangeRateLrd:
        row.exchange_rate_lrd !== undefined || row.exchangeRateLrd !== undefined
          ? row.exchange_rate_lrd !== null && row.exchangeRateLrd !== null
            ? Number(row.exchange_rate_lrd ?? row.exchangeRateLrd)
            : null
          : undefined,
      lrdRoundingStep:
        row.lrd_rounding_step !== undefined || row.lrdRoundingStep !== undefined
          ? Number(row.lrd_rounding_step ?? row.lrdRoundingStep ?? 5)
          : undefined,
      baseSubtotalUsd:
        row.base_subtotal_usd !== undefined || row.baseSubtotalUsd !== undefined
          ? Number(row.base_subtotal_usd ?? row.baseSubtotalUsd ?? 0)
          : undefined,
      baseDiscountUsd:
        row.base_discount_usd !== undefined || row.baseDiscountUsd !== undefined
          ? Number(row.base_discount_usd ?? row.baseDiscountUsd ?? 0)
          : undefined,
      baseTotalUsd:
        row.base_total_usd !== undefined || row.baseTotalUsd !== undefined
          ? Number(row.base_total_usd ?? row.baseTotalUsd ?? 0)
          : undefined,
      amountTendered:
        row.amount_tendered !== undefined || row.amountTendered !== undefined
          ? Number(row.amount_tendered ?? row.amountTendered ?? 0)
          : undefined,
      changeDue:
        row.change_due !== undefined || row.changeDue !== undefined
          ? Number(row.change_due ?? row.changeDue ?? 0)
          : undefined,
      cancelledAt: (row.cancelled_at ?? row.cancelledAt) || undefined,
      cancelledBy: (row.cancelled_by ?? row.cancelledBy) || undefined,
      cancelledByEmail: (row.cancelled_by_email ?? row.cancelledByEmail) || undefined,
      cancelReason: (row.cancel_reason ?? row.cancelReason) || undefined,
      voidedAt: (row.voided_at ?? row.voidedAt) || undefined,
      voidedBy: (row.voided_by ?? row.voidedBy) || undefined,
      voidedByEmail: (row.voided_by_email ?? row.voidedByEmail) || undefined,
      voidReason: (row.void_reason ?? row.voidReason) || undefined,
      stockRestoredAt: (row.stock_restored_at ?? row.stockRestoredAt) || undefined,
      paymentVerifiedAt: (row.payment_verified_at ?? row.paymentVerifiedAt) || undefined,
      paymentVerifiedByEmail: (row.payment_verified_by_email ?? row.paymentVerifiedByEmail) || undefined,
      customerNotes: (row.customer_notes ?? row.customerNotes) || undefined,
      items: Array.isArray(row.order_items ?? row.items)
        ? (row.order_items ?? row.items).map((item: any) => ({
            id: item.id,
            orderId: item.order_id ?? item.orderId ?? row.id,
            productId: item.product_id ?? item.productId ?? '',
            variantId: (item.variant_id ?? item.variantId) || undefined,
            productName: item.product_name ?? item.productName,
            selectedVariant: (item.selected_variant ?? item.selectedVariant) || undefined,
            skuSnapshot: (item.sku_snapshot ?? item.skuSnapshot) || undefined,
            barcodeSnapshot: (item.barcode_snapshot ?? item.barcodeSnapshot) || undefined,
            quantity: Number(item.quantity || 1),
            unitPrice: Number(item.unit_price ?? item.unitPrice ?? 0),
            subtotal: Number(item.subtotal || 0)
          }))
        : [],
      createdAt: row.created_at ?? row.createdAt ?? new Date().toISOString(),
      updatedAt: row.updated_at ?? row.updatedAt ?? row.created_at ?? new Date().toISOString()
    };
  }

  async syncAdminOrdersFromSupabase(): Promise<Order[]> {
    if (!supabase) {
      throw new Error('Supabase client is not configured.');
    }
    const { data, error } = await supabase
      .from('orders')
      .select('*, order_items(*)')
      .order('created_at', { ascending: false });

    if (error) {
      throw new Error(error.message || 'Failed to sync orders from Supabase database.');
    }

    if (!Array.isArray(data)) {
      throw new Error('Invalid order records returned from database.');
    }

    const mapped: Order[] = data.map((row: any) => this.mapOrderRow(row));
    this.set(STORAGE_KEYS.ORDERS, mapped);
    return mapped;
  }

  private async parseApiResponseSafe(res: Response): Promise<{
    data: any;
    rawText: string;
    shouldFallbackToRpc: boolean;
    isHtmlResponse: boolean;
  }> {
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text().catch(() => '');
    const trimmed = rawText.trim();
    const isHtmlResponse =
      contentType.includes('text/html') ||
      trimmed.startsWith('<!') ||
      trimmed.startsWith('<html') ||
      trimmed.startsWith('<');

    let data: any = {};
    if (trimmed && !isHtmlResponse) {
      try {
        data = JSON.parse(trimmed);
      } catch {
        data = {};
      }
    }

    const errText = typeof data?.error === 'string' ? data.error : '';
    const isServerConfigMismatch =
      res.status === 503 &&
      (errText.includes('SUPABASE_SERVICE_ROLE_KEY') ||
        errText.includes('SUPABASE_ANON_KEY') ||
        errText.includes('Invalid API key') ||
        errText.includes('Supabase server configuration is missing'));

    const shouldFallbackToRpc =
      isHtmlResponse ||
      res.status === 404 ||
      res.status === 405 ||
      isServerConfigMismatch;

    return { data, rawText, shouldFallbackToRpc, isHtmlResponse };
  }

  private async fetchWithFreshStaffJwt(
    url: string,
    init: { method: string; body?: string; contentTypeJson?: boolean },
    initialToken: string
  ): Promise<{
    res: Response;
    parsed: { data: any; rawText: string; shouldFallbackToRpc: boolean; isHtmlResponse: boolean };
    refreshedLiveSession: boolean;
  }> {
    const buildHeaders = (jwt: string): Record<string, string> => {
      const headers: Record<string, string> = { Authorization: `Bearer ${jwt}` };
      if (init.contentTypeJson) {
        headers['Content-Type'] = 'application/json';
      }
      return headers;
    };

    let res = await fetch(url, {
      method: init.method,
      headers: buildHeaders(initialToken),
      body: init.body
    });
    let parsed = await this.parseApiResponseSafe(res);
    let refreshedLiveSession = false;

    // If the server rejected the JWT with 401, force-refresh the Supabase Auth session and retry once
    if (res.status === 401 && !parsed.shouldFallbackToRpc) {
      const freshToken = await this.readIndividualStaffJwt(true);
      if (freshToken) {
        refreshedLiveSession = true;
        res = await fetch(url, {
          method: init.method,
          headers: buildHeaders(freshToken),
          body: init.body
        });
        parsed = await this.parseApiResponseSafe(res);
      }
    }

    return { res, parsed, refreshedLiveSession };
  }

  private formatPosRpcError(err: any, fnName: string, fallbackMsg: string): string {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').trim();
    if (code === 'PGRST202' || (code === '42883' && msg.toLowerCase().includes(fnName))) {
      return `POS database function (${fnName}) is not deployed in Supabase yet. Run migration 20261212_pos_only_deployment.sql in Supabase SQL Editor.`;
    }
    if (code === '42501' && msg.toLowerCase().includes('authenticated backend server')) {
      return `Please run the updated supabase/migrations/20261212_pos_only_deployment.sql in Supabase SQL Editor to enable direct verified staff POS checkout.`;
    }
    return msg || fallbackMsg;
  }

  async fetchActiveExchangeRateAsync(): Promise<ExchangeRateInfo> {
    const token = await this.readIndividualStaffJwt();
    const settingsRate = Number(this.getSettings().usdToLrdRate);
    const settingsStep = Number(this.getSettings().lrdRoundingStep || 5);

    if (token) {
      try {
        const res = await fetch('/api/pos/exchange-rate', {
          method: 'GET',
          headers: { Authorization: `Bearer ${token}` }
        });
        const { data } = await this.parseApiResponseSafe(res);
        if (res.ok && data?.success) {
          return {
            configured: Boolean(data.configured && Number(data.rate) > 0),
            rate: Number(data.rate) > 0 ? Number(data.rate) : null,
            lrdRoundingStep: Number(data.lrdRoundingStep || settingsStep || 5),
            updatedByEmail: data.updatedByEmail || null,
            updatedAt: data.updatedAt || null,
            notes: data.notes || null
          };
        }
      } catch {
        // Fall through to direct RLS-protected exchange_rates query
      }

      if (supabase && isSupabaseConfigured) {
        try {
          const { data: rows, error } = await supabase
            .from('exchange_rates')
            .select('rate, lrd_rounding_step, updated_by_email, created_at, notes')
            .eq('base_currency', 'USD')
            .eq('quote_currency', 'LRD')
            .eq('is_active', true)
            .order('created_at', { ascending: false })
            .limit(1);

          if (!error && Array.isArray(rows) && rows.length > 0 && Number(rows[0].rate) > 0) {
            return {
              configured: true,
              rate: Number(rows[0].rate),
              lrdRoundingStep: Number(rows[0].lrd_rounding_step || settingsStep || 5),
              updatedByEmail: rows[0].updated_by_email || null,
              updatedAt: rows[0].created_at || null,
              notes: rows[0].notes || null
            };
          }
        } catch {
          // Fallback to configured site_settings value only if explicitly positive
        }
      }
    }

    if (Number.isFinite(settingsRate) && settingsRate > 0) {
      return {
        configured: true,
        rate: settingsRate,
        lrdRoundingStep: settingsStep
      };
    }

    return {
      configured: false,
      rate: null,
      lrdRoundingStep: settingsStep
    };
  }

  async saveExchangeRateAsync(payload: {
    rate: number;
    lrdRoundingStep?: number;
    notes?: string;
  }): Promise<ExchangeRateInfo> {
    const token = await this.readIndividualStaffJwt();
    if (!token) {
      throw new Error(
        'Individual Supabase Auth Super Admin sign-in is required to update the USD to LRD exchange rate.'
      );
    }

    let saved: any = null;
    let shouldTryRpc = false;

    try {
      const { res, parsed, refreshedLiveSession } = await this.fetchWithFreshStaffJwt(
        '/api/pos/exchange-rate',
        { method: 'POST', body: JSON.stringify(payload), contentTypeJson: true },
        token
      );
      if (res.ok && parsed.data?.success) {
        saved = parsed.data;
      } else if (parsed.shouldFallbackToRpc || (res.status === 401 && refreshedLiveSession)) {
        shouldTryRpc = true;
      } else if (res.status === 401) {
        throw new Error('Your staff session has expired. Please sign out and sign back in to continue.');
      } else {
        throw new Error(parsed.data?.error || 'Failed to update exchange rate.');
      }
    } catch (err: any) {
      if (err instanceof TypeError) {
        shouldTryRpc = true;
      } else {
        throw err;
      }
    }

    if (!saved && shouldTryRpc) {
      if (!supabase || !isSupabaseConfigured) {
        throw new Error('Supabase client is not configured to update the exchange rate.');
      }
      const { data: rpcData, error } = await supabase.rpc('set_active_exchange_rate', {
        p_rate: Math.round(Number(payload.rate) * 10000) / 10000,
        p_lrd_rounding_step: Number(payload.lrdRoundingStep || 5),
        p_updated_by: null,
        p_updated_by_email: null,
        p_notes: payload.notes?.trim() || null
      });
      if (error) {
        throw new Error(
          this.formatPosRpcError(error, 'set_active_exchange_rate', 'Failed to update exchange rate.')
        );
      }
      const unwrapped = Array.isArray(rpcData) ? rpcData[0] : rpcData;
      saved = {
        rate: Number(unwrapped?.rate ?? payload.rate),
        lrdRoundingStep: Number(unwrapped?.lrdRoundingStep ?? payload.lrdRoundingStep ?? 5),
        updatedByEmail: unwrapped?.updatedByEmail || null,
        updatedAt: unwrapped?.createdAt || new Date().toISOString(),
        notes: unwrapped?.notes ?? (payload.notes?.trim() || null)
      };
    }

    const currentSettings = this.getSettings();
    this.set(STORAGE_KEYS.SETTINGS, {
      ...currentSettings,
      usdToLrdRate: Number(saved.rate),
      lrdRoundingStep: Number(saved.lrdRoundingStep || 5)
    });

    return {
      configured: true,
      rate: Number(saved.rate),
      lrdRoundingStep: Number(saved.lrdRoundingStep || 5),
      updatedByEmail: saved.updatedByEmail || null,
      updatedAt: saved.updatedAt || null,
      notes: saved.notes || null
    };
  }

  async fetchRecentPosSalesAsync(): Promise<Order[]> {
    const cachedPosSales = this.getOrders().filter(o => o.salesChannel === 'pos');
    const token = await this.readIndividualStaffJwt().catch(() => null);
    if (!token) {
      return cachedPosSales;
    }

    try {
      const res = await fetch('/api/pos/checkout', {
        method: 'GET',
        headers: { Authorization: `Bearer ${token}` }
      });
      const parsed = await this.parseApiResponseSafe(res);
      if (res.ok && parsed.data?.success && Array.isArray(parsed.data.sales)) {
        const mapped = parsed.data.sales.map((row: any) => this.mapOrderRow(row));
        const nonPos = this.getOrders().filter(o => o.salesChannel !== 'pos');
        this.set(STORAGE_KEYS.ORDERS, [...nonPos, ...mapped]);
        return mapped;
      }
      if (!parsed.shouldFallbackToRpc) {
        return cachedPosSales;
      }
    } catch {
      // Fall through to RLS-protected direct query
    }

    if (!supabase || !isSupabaseConfigured) {
      return cachedPosSales;
    }

    try {
      const { data: authData } = await supabase.auth.getUser();
      let staffRole: string | null = null;
      if (authData?.user?.id) {
        const { data: profile } = await supabase
          .from('admin_profiles')
          .select('role')
          .eq('user_id', authData.user.id)
          .eq('is_active', true)
          .maybeSingle();
        staffRole = profile?.role || null;
      }

      const { data: rows, error } = await supabase
        .from('orders')
        .select('*, order_items(*)')
        .eq('sales_channel', 'pos')
        .order('created_at', { ascending: false })
        .limit(30);

      if (error || !Array.isArray(rows)) {
        return cachedPosSales;
      }

      const safeRows =
        staffRole === 'cashier'
          ? rows.map((row: any) => ({
              ...row,
              customer_name: row.customer_name || 'Walk-in Customer',
              customer_phone: null,
              customer_email: null,
              customer_address: null,
              customer_notes: null
            }))
          : rows;

      const mapped = safeRows.map((row: any) => this.mapOrderRow(row));
      const nonPos = this.getOrders().filter(o => o.salesChannel !== 'pos');
      this.set(STORAGE_KEYS.ORDERS, [...nonPos, ...mapped]);
      return mapped;
    } catch {
      return cachedPosSales;
    }
  }

  async submitPosSaleAsync(payload: {
    items: Array<{ productId: string; variantId?: string | null; quantity: number }>;
    currency: PosCurrency;
    paymentMethod: PosPaymentMethod;
    amountTendered: number;
    discountAmount: number;
    discountReason?: string;
    paymentReference?: string;
    customerName?: string;
    customerPhone?: string;
    customerNotes?: string;
    clientRequestId: string;
  }): Promise<{ receipt: Order; idempotentReplay: boolean }> {
    const token = await this.readIndividualStaffJwt();
    if (!token) {
      throw new Error(
        'Individual Supabase Auth staff sign-in is required to process POS sales.'
      );
    }

    const sanitizedItems = payload.items.map(i => ({
      productId: i.productId,
      variantId: i.variantId || '',
      quantity: i.quantity
    }));

    let rawReceipt: any = null;
    let idempotentReplay = false;
    let shouldTryRpc = false;

    try {
      const requestBody = JSON.stringify({
        items: payload.items.map(i => ({
          productId: i.productId,
          variantId: i.variantId || undefined,
          quantity: i.quantity
        })),
        currency: payload.currency,
        paymentMethod: payload.paymentMethod,
        amountTendered: payload.amountTendered,
        discountAmount: payload.discountAmount,
        discountReason: payload.discountReason || undefined,
        paymentReference: payload.paymentReference || undefined,
        customerName: payload.customerName || undefined,
        customerPhone: payload.customerPhone || undefined,
        customerNotes: payload.customerNotes || undefined,
        clientRequestId: payload.clientRequestId
      });

      const { res, parsed, refreshedLiveSession } = await this.fetchWithFreshStaffJwt(
        '/api/pos/checkout',
        { method: 'POST', body: requestBody, contentTypeJson: true },
        token
      );
      const { data, rawText, shouldFallbackToRpc } = parsed;

      if (res.ok && data?.success && data?.receipt) {
        rawReceipt = data.receipt;
        idempotentReplay = Boolean(data.idempotentReplay);
      } else if (
        shouldFallbackToRpc ||
        (res.ok && Array.isArray(data?.sales)) ||
        (res.status === 401 && refreshedLiveSession)
      ) {
        // Server either returned HTML/missing route/config mismatch, or still rejected a freshly refreshed
        // Supabase Auth JWT (e.g. server SUPABASE_URL/ANON_KEY mismatch) -> execute verified direct RPC
        shouldTryRpc = true;
      } else if (res.status === 401) {
        throw new Error(
          'Your staff session has expired. Please sign out and sign back in to complete sales.'
        );
      } else {
        if (data?.error) {
          throw new Error(String(data.error));
        }
        const snippet = rawText.trim().slice(0, 140);
        throw new Error(
          snippet
            ? `Failed to complete POS checkout (${res.status}): ${snippet}`
            : `Failed to complete POS checkout (${res.status}).`
        );
      }
    } catch (err: any) {
      if (err instanceof TypeError) {
        shouldTryRpc = true;
      } else {
        throw err;
      }
    }

    if (!rawReceipt && shouldTryRpc) {
      if (!supabase || !isSupabaseConfigured) {
        throw new Error(
          'POS checkout API is unavailable and Supabase client is not configured.'
        );
      }

      const { data: rpcData, error } = await supabase.rpc('create_pos_sale', {
        p_items: sanitizedItems,
        p_currency: payload.currency,
        p_payment_method: payload.paymentMethod,
        p_amount_tendered: Math.round(Number(payload.amountTendered || 0) * 100) / 100,
        p_discount_amount: Math.round(Number(payload.discountAmount || 0) * 100) / 100,
        p_discount_reason: payload.discountReason?.trim() || null,
        p_payment_reference: payload.paymentReference?.trim() || null,
        p_customer_name: payload.customerName?.trim() || null,
        p_customer_phone: payload.customerPhone?.trim() || null,
        p_customer_notes: payload.customerNotes?.trim() || null,
        p_staff_user_id: null,
        p_staff_email: null,
        p_staff_name: null,
        p_client_request_id: payload.clientRequestId
      });

      if (error) {
        throw new Error(
          this.formatPosRpcError(
            error,
            'create_pos_sale',
            'Unable to complete POS sale. Please verify stock and payment details.'
          )
        );
      }

      const unwrapped = Array.isArray(rpcData) ? rpcData[0] : rpcData;
      if (!unwrapped?.id || !unwrapped?.orderReference) {
        throw new Error('Database returned an incomplete POS receipt confirmation.');
      }
      rawReceipt = unwrapped;
      idempotentReplay = Boolean(unwrapped.idempotentReplay);
    }

    const mappedReceipt = this.mapOrderRow(rawReceipt);
    this.recordConfirmedOrderLocally(mappedReceipt);
    return {
      receipt: mappedReceipt,
      idempotentReplay
    };
  }

  async adjustProductStockAsync(payload: {
    productId: string;
    variantId?: string | null;
    adjustmentType: 'restock' | 'adjustment' | 'damage' | 'set';
    quantityDelta?: number | null;
    newQuantity?: number | null;
    expectedStock?: number | null;
    reason: string;
  }): Promise<{
    productId: string;
    variantId: string | null;
    stockBefore: number;
    quantityDelta: number;
    stockAfter: number;
    parentStockQuantity: number;
  }> {
    const res = await this.persistViaAdminApi<{ adjustment: any }>('adjust_stock', {
      productId: payload.productId,
      variantId: payload.variantId || null,
      adjustmentType: payload.adjustmentType,
      quantityDelta: payload.quantityDelta ?? null,
      newQuantity: payload.newQuantity ?? null,
      expectedStock: payload.expectedStock ?? null,
      reason: payload.reason.trim()
    });

    const adj = res.adjustment;
    const products = this.getProducts();
    const updatedProducts = products.map(p => {
      if (p.id !== payload.productId) return p;
      const nextVariants =
        adj.variantId && Array.isArray(p.variants)
          ? p.variants.map(v =>
              v.id === adj.variantId ? { ...v, stockQuantity: Number(adj.stockAfter) } : v
            )
          : p.variants;
      return {
        ...p,
        stockQuantity: Number(adj.parentStockQuantity ?? adj.stockAfter ?? p.stockQuantity),
        variants: nextVariants,
        updatedAt: new Date().toISOString()
      };
    });
    this.set(STORAGE_KEYS.PRODUCTS, updatedProducts);
    return adj;
  }

  async cancelOrderAsync(orderReference: string, reason: string): Promise<Order | undefined> {
    const res = await this.persistViaAdminApi<{ order: any }>('cancel_order', {
      orderReference: orderReference.trim().toUpperCase(),
      reason: reason.trim()
    });

    const orders = this.getOrders().map(o =>
      o.orderReference === orderReference.trim().toUpperCase()
        ? {
            ...o,
            orderStatus: 'Cancelled' as Order['orderStatus'],
            cancelledAt: res.order?.cancelledAt || new Date().toISOString(),
            cancelledBy: res.order?.cancelledBy,
            cancelledByEmail: res.order?.cancelledByEmail,
            cancelReason: res.order?.cancelReason || reason.trim(),
            stockRestoredAt: res.order?.stockRestoredAt || new Date().toISOString(),
            updatedAt: new Date().toISOString()
          }
        : o
    );
    this.set(STORAGE_KEYS.ORDERS, orders);
    await this.syncCatalogFromSupabase().catch(() => {});
    return orders.find(o => o.orderReference === orderReference.trim().toUpperCase());
  }

  async voidPosSaleAsync(payload: {
    orderReference: string;
    action: 'void' | 'refund';
    reason: string;
  }): Promise<Order | undefined> {
    const token = await this.readIndividualStaffJwt();
    if (!token) {
      throw new Error('Individual Supabase Auth supervisor sign-in is required to void or refund a POS sale.');
    }

    const refUpper = payload.orderReference.trim().toUpperCase();
    const targetStatus: Order['orderStatus'] = payload.action === 'refund' ? 'Refunded' : 'Voided';

    let v: any = null;
    let shouldTryRpc = false;

    try {
      const { res, parsed, refreshedLiveSession } = await this.fetchWithFreshStaffJwt(
        '/api/pos/void',
        {
          method: 'POST',
          contentTypeJson: true,
          body: JSON.stringify({
            action: payload.action,
            orderReference: refUpper,
            targetStatus,
            reason: payload.reason.trim()
          })
        },
        token
      );

      if (res.ok && parsed.data?.success) {
        v = parsed.data.voidedOrder;
      } else if (parsed.shouldFallbackToRpc || (res.status === 401 && refreshedLiveSession)) {
        shouldTryRpc = true;
      } else if (res.status === 401) {
        throw new Error('Your staff session has expired. Please sign out and sign back in to continue.');
      } else {
        throw new Error(parsed.data?.error || 'Failed to void or refund POS receipt.');
      }
    } catch (err: any) {
      if (err instanceof TypeError) {
        shouldTryRpc = true;
      } else {
        throw err;
      }
    }

    if (!v && shouldTryRpc) {
      if (!supabase || !isSupabaseConfigured) {
        throw new Error('Supabase client is not configured to void or refund POS receipts.');
      }
      const { data: rpcData, error } = await supabase.rpc('void_pos_order', {
        p_order_reference: refUpper,
        p_target_status: targetStatus,
        p_reason: payload.reason.trim(),
        p_staff_user_id: null,
        p_staff_email: null
      });
      if (error) {
        throw new Error(
          this.formatPosRpcError(error, 'void_pos_order', 'Failed to void or refund POS receipt.')
        );
      }
      v = Array.isArray(rpcData) ? rpcData[0] : rpcData;
    }

    const orders = this.getOrders().map(o =>
      o.orderReference === refUpper
        ? {
            ...o,
            orderStatus: (v?.orderStatus || targetStatus) as Order['orderStatus'],
            paymentStatus: (v?.paymentStatus || o.paymentStatus) as PaymentStatus,
            voidedAt: v?.voidedAt || new Date().toISOString(),
            voidedBy: v?.voidedBy,
            voidedByEmail: v?.voidedByEmail,
            voidReason: v?.voidReason || payload.reason.trim(),
            stockRestoredAt: v?.stockRestoredAt || new Date().toISOString(),
            updatedAt: new Date().toISOString()
          }
        : o
    );
    this.set(STORAGE_KEYS.ORDERS, orders);
    await this.syncCatalogFromSupabase().catch(() => {});
    return orders.find(o => o.orderReference === refUpper);
  }

  async verifyOrderPaymentAsync(payload: {
    orderReference: string;
    paymentReference?: string;
    salesChannel?: 'online' | 'pos';
  }): Promise<Order | undefined> {
    const refUpper = payload.orderReference.trim().toUpperCase();
    let verifiedRow: any = null;

    if (payload.salesChannel === 'pos') {
      const token = await this.readIndividualStaffJwt();
      if (!token) {
        throw new Error('Individual Supabase Auth supervisor sign-in is required to verify POS payments.');
      }
      let shouldTryRpc = false;
      try {
        const { res, parsed, refreshedLiveSession } = await this.fetchWithFreshStaffJwt(
          '/api/pos/void',
          {
            method: 'POST',
            contentTypeJson: true,
            body: JSON.stringify({
              action: 'verify_payment',
              orderReference: refUpper,
              paymentReference: payload.paymentReference?.trim() || undefined
            })
          },
          token
        );
        if (res.ok && parsed.data?.success) {
          verifiedRow = parsed.data.order;
        } else if (parsed.shouldFallbackToRpc || (res.status === 401 && refreshedLiveSession)) {
          shouldTryRpc = true;
        } else if (res.status === 401) {
          throw new Error('Your staff session has expired. Please sign out and sign back in to continue.');
        } else {
          throw new Error(parsed.data?.error || 'Failed to verify POS order payment.');
        }
      } catch (err: any) {
        if (err instanceof TypeError) {
          shouldTryRpc = true;
        } else {
          throw err;
        }
      }

      if (!verifiedRow && shouldTryRpc) {
        if (!supabase || !isSupabaseConfigured) {
          throw new Error('Supabase client is not configured to verify POS payments.');
        }
        const { data: rpcData, error } = await supabase.rpc('verify_order_payment', {
          p_order_reference: refUpper,
          p_payment_reference: payload.paymentReference?.trim() || null,
          p_staff_user_id: null,
          p_staff_email: null
        });
        if (error) {
          throw new Error(
            this.formatPosRpcError(error, 'verify_order_payment', 'Failed to verify POS order payment.')
          );
        }
        verifiedRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
      }
    } else {
      const res = await this.persistViaAdminApi<{ order: any }>('verify_external_payment', {
        orderReference: refUpper,
        paymentReference: payload.paymentReference?.trim() || undefined
      });
      verifiedRow = res.order;
    }

    const orders = this.getOrders().map(o =>
      o.orderReference === refUpper
        ? {
            ...o,
            paymentStatus: 'Paid' as PaymentStatus,
            orderStatus: (verifiedRow?.orderStatus || o.orderStatus) as Order['orderStatus'],
            paymentVerifiedAt: verifiedRow?.paymentVerifiedAt || new Date().toISOString(),
            paymentReference: payload.paymentReference?.trim() || o.paymentReference,
            updatedAt: new Date().toISOString()
          }
        : o
    );
    this.set(STORAGE_KEYS.ORDERS, orders);
    return orders.find(o => o.orderReference === refUpper);
  }

  async updateOrderStatusAsync(
    orderId: string,
    status: Order['orderStatus'],
    paymentStatus?: Order['paymentStatus']
  ): Promise<Order | undefined> {
    if (status === 'Cancelled' || status === 'Voided' || status === 'Refunded') {
      throw new Error(
        `Use the dedicated Cancellation or Void/Refund workflow to set '${status}' so inventory is restored atomically.`
      );
    }
    if (paymentStatus === 'Paid') {
      throw new Error(
        'Use the dedicated Payment Verification workflow before marking an order Paid.'
      );
    }

    const orders = this.getOrders();
    const index = orders.findIndex(o => o.id === orderId || o.orderReference === orderId);
    if (index < 0) return undefined;

    const target = orders[index];
    if (supabase && isSupabaseConfigured) {
      await this.persistViaAdminApi('update_order_status', {
        orderReference: target.orderReference,
        orderStatus: status,
        paymentStatus
      });
    }

    orders[index].orderStatus = status;
    if (paymentStatus) {
      orders[index].paymentStatus = paymentStatus;
    }
    orders[index].updatedAt = new Date().toISOString();
    this.set(STORAGE_KEYS.ORDERS, orders);
    return orders[index];
  }

  // Enquiries
  getEnquiries(): Enquiry[] {
    return this.get<Enquiry[]>(STORAGE_KEYS.ENQUIRIES, INITIAL_ENQUIRIES);
  }

  async syncAdminEnquiriesFromSupabase(): Promise<Enquiry[]> {
    const localEnquiries = this.getEnquiries();
    if (!supabase) return localEnquiries;
    try {
      const { data, error } = await supabase
        .from('enquiries')
        .select('*')
        .order('created_at', { ascending: false });

      if (!error && Array.isArray(data)) {
        const mapped: Enquiry[] = data.map((row: any) => ({
          id: row.id,
          fullName: row.full_name,
          phone: row.phone,
          email: row.email || undefined,
          subject: row.subject,
          message: row.message,
          status: row.status || 'New',
          createdAt: row.created_at
        }));
        this.set(STORAGE_KEYS.ENQUIRIES, mapped);
        return mapped;
      }
    } catch {
      // Keep local enquiries when offline
    }
    return localEnquiries;
  }

  createEnquiry(enquiry: Omit<Enquiry, 'id' | 'createdAt' | 'status'>): Enquiry {
    const list = this.getEnquiries();
    const newEnquiry: Enquiry = {
      ...enquiry,
      id: `enq-${Date.now()}`,
      status: 'New',
      createdAt: new Date().toISOString()
    };
    list.unshift(newEnquiry);
    this.set(STORAGE_KEYS.ENQUIRIES, list);

    // Sync to Supabase enquiries table
    if (supabase) {
      Promise.resolve(
        supabase
          .from('enquiries')
          .insert({
            full_name: newEnquiry.fullName,
            phone: newEnquiry.phone,
            email: newEnquiry.email || null,
            subject: newEnquiry.subject,
            message: newEnquiry.message,
            status: newEnquiry.status
          })
      )
        .then(({ error }: any) => {
          if (error) console.info('Supabase enquiry sync note:', error.message);
        })
        .catch(() => {});
    }

    return newEnquiry;
  }

  updateEnquiryStatus(id: string, status: Enquiry['status']): void {
    const list = this.getEnquiries();
    const index = list.findIndex(e => e.id === id);
    if (index >= 0) {
      list[index].status = status;
      this.set(STORAGE_KEYS.ENQUIRIES, list);
      if (supabase) {
        Promise.resolve(
          supabase.from('enquiries').update({ status }).eq('id', id)
        ).catch(() => {});
      }
    }
  }

  // Reset to initial seed
  resetDefaults(): void {
    this.set(STORAGE_KEYS.SETTINGS, INITIAL_SETTINGS);
    this.set(STORAGE_KEYS.CATEGORIES, INITIAL_CATEGORIES);
    this.set(STORAGE_KEYS.PRODUCTS, INITIAL_PRODUCTS);
    this.set(STORAGE_KEYS.ORDERS, INITIAL_ORDERS);
    this.set(STORAGE_KEYS.ENQUIRIES, INITIAL_ENQUIRIES);
  }
}

export const store = new StoreRepository();
