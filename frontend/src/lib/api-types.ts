/**
 * ================================================================
 * API TYPES — Backend Response Type Definitions
 * ================================================================
 *
 * Mirrors NestJS DTOs for type-safe data fetching.
 * Used by TanStack Query hooks.
 * ================================================================
 */

// ================================================================
// STADIUM
// ================================================================

export interface Stadium {
  id: string;
  name: string;
  description?: string;
  address: string;
  latitude: number;
  longitude: number;
  /** Stadium type: football, futsal, tennis */
  type: 'football' | 'futsal' | 'tennis';
  /** Price per hour in UZS */
  pricePerHour: number;
  /** Overall rating 0-5 */
  rating: number;
  /** Total reviews count */
  reviewCount: number;
  /** Primary image path (Bunny CDN) */
  imageUrl: string;
  /** All images */
  images: string[];
  /** Features: showers, parking, lights, etc. */
  facilities: string[];
  /** Operating hours */
  openTime: string;
  closeTime: string;
  /** Is currently open */
  isOpen: boolean;
  /** Owner info */
  ownerId: string;
  ownerName?: string;
  /** Distance in meters (when geo-sorted) */
  distance?: number;
  createdAt: string;
}

export interface StadiumFilters {
  query?: string;
  type?: 'football' | 'futsal' | 'tennis';
  minPrice?: number;
  maxPrice?: number;
  minRating?: number;
  sort?: 'price_asc' | 'price_desc' | 'rating' | 'distance' | 'newest';
  latitude?: number;
  longitude?: number;
  maxDistance?: number;
}

// ================================================================
// TIME SLOT / AVAILABILITY
// ================================================================

export interface TimeSlot {
  id: string;
  startTime: string;
  endTime: string;
  isAvailable: boolean;
  price: number;
}

export interface StadiumAvailability {
  stadiumId: string;
  date: string;
  slots: TimeSlot[];
  /** Overall: 'available' | 'limited' | 'full' */
  status: 'available' | 'limited' | 'full';
}

// ================================================================
// BOOKING
// ================================================================

export type BookingStatus =
  | 'pending'
  | 'confirmed'
  | 'cancelled'
  | 'completed';

export interface Booking {
  id: string;
  stadiumId: string;
  stadiumName: string;
  stadiumImage: string;
  date: string;
  startTime: string;
  endTime: string;
  totalPrice: number;
  status: BookingStatus;
  paymentStatus: 'pending' | 'paid' | 'refunded';
  createdAt: string;
}

export interface CreateBookingRequest {
  stadiumId: string;
  date: string;
  slotIds: string[];
  /** Optional promo code */
  promoCode?: string;
}

export interface CreateBookingResponse {
  booking: Booking;
  /** Payment URL if payment required */
  paymentUrl?: string;
}

// ================================================================
// FAVORITES
// ================================================================

export interface FavoriteStadium extends Stadium {
  favoriteId: string;
  favoritedAt: string;
}

// ================================================================
// USER PROFILE
// ================================================================

export interface UserProfile {
  id: string;
  telegramId: string;
  firstName: string;
  lastName?: string;
  username?: string;
  phone?: string;
  email?: string;
  avatarUrl?: string;
  role: 'user' | 'admin' | 'superadmin';
  createdAt: string;
}

export interface UserStats {
  totalBookings: number;
  totalFavorites: number;
  totalReviews: number;
  totalSpent: number;
}
