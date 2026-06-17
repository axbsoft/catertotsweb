
export enum Role {
  PARENT = 'PARENT',
  ADMIN = 'ADMIN', // Ops Manager
  SCHOOL_ADMIN = 'SCHOOL_ADMIN',
  SUPER_ADMIN = 'SUPER_ADMIN', // Owner
  STAFF = 'STAFF'
}

export type ViewMode = 'planner' | 'customizer' | 'onboarding' | 'menu-view' | 'edit-student' | 'history' | 'route-view' | 'checkout' | 'membership' | 'quick-fill' | 'kid-view' | 'report-card';
export type AdminTab = 'dashboard' | 'production' | 'labels' | 'menu' | 'inventory' | 'customers' | 'reports' | 'team';
export type PortionSize = 'Regular' | 'Junior';
export type MealRating = 'liked' | 'neutral' | 'disliked';

export interface School {
  id: string;
  name: string;
  code: string;
  address: string;
  phone: string;
  minOrderRequirement: number;
}

export interface MenuItem {
  id: string;
  name: string;
  description: string;
  category: 'entree' | 'side' | 'drink' | 'snack' | 'condiment' | 'family_tray';
  price: number;
  juniorPrice?: number;
  tags: string[];
  image: string;
  nutrition?: {
    calories: number;
    protein: string;
    carbs: string;
    fat: string;
    allergens: string[];
  };
  portionUnit: 'count' | 'oz' | 'cup' | 'slice' | 'bag' | 'tbsp';
  portionRegular: number;
  portionJunior: number;
}

export interface Student {
  id: string;
  name: string;
  schoolId: string;
  schoolName?: string;
  schoolCode?: string;
  grade: string;
  allergies: string[];
  strictMode: boolean;
  portionSize: PortionSize;
  birthday: string;
  subscription?: {
    status: string;
    plan: string;
    renewsAt: string;
  };
}

export interface User {
  id: string;
  email: string;
  name: string;
  phone?: string;
  role: Role;
  students: Student[];
  creditBalance: number;
  schoolName?: string;
  schoolCode?: string;
  schoolAddress?: string;
  schoolPhone?: string;
  createdAt?: string;
  address?: string;
  kidModePin?: string; // New field for security
}

export interface OrderDetail {
  id: string;
  studentId: string;
  schoolId: string;
  date: string; // The date the meal is served
  createdAt?: string; // The date the order was placed
  entreeId: string;
  sideIds: string[];
  drinkId?: string;
  familyTrayId?: string; // New: Selected Family Tray items for parents
  status: 'pending' | 'confirmed' | 'cancelled' | 'delivered';
  totalPrice: number;
  portionSize: PortionSize;
  notes?: string;
  rating?: MealRating; // Deprecated, kept for backward compatibility
  itemRatings?: Record<string, MealRating>; // New: Key is Item ID, Value is Rating
  userId?: string;
}

export interface InventoryHistory {
    id: string; 
    date: string; 
    change: number; 
    newQuantity: number; 
    reason: string; 
    user: string;
}

export interface InventoryItem {
  id: string;
  name: string;
  quantity: number;
  unit: string;
  threshold: number;
  category: string;
  pricePerUnit: number;
  lastUpdated: string;
  history: InventoryHistory[];
}

export interface RecipeIngredient {
    inventoryItemId: string; 
    quantity: number; 
    unit: string; 
}

export interface Recipe {
  id: string;
  menuItemId: string;
  instructions: string[];
  ingredients: RecipeIngredient[];
  prepTimeMinutes: number;
  yield: number;
}

export interface BulkOrderItem {
  itemId: string;
  quantity: number;
  portionSize: PortionSize;
}

export interface BulkOrder {
  id: string;
  schoolId: string;
  date: string;
  createdAt?: string; // The date the bulk order was placed
  items: BulkOrderItem[];
  status: 'pending' | 'confirmed' | 'cancelled';
  totalPrice: number;
  notes?: string;
  serviceStyle?: 'boxed' | 'family';
}

export interface MenuTemplateDay {
    itemIds: string[];
}

export interface MenuTemplate {
    id: string;
    name: string;
    days: MenuTemplateDay[];
    itemCount: number;
    sourceSchoolName?: string;
    savedAt?: string;
}

export interface Invitation {
    id: string;
    email: string;
    role: Role;
    status: 'pending' | 'accepted';
    createdAt: string;
}
