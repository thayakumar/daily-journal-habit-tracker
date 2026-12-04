import { Car, ShoppingBag, Sparkles, Film, Utensils, HelpCircle, Landmark, Gift, Wallet, House, HeartPulse, Shield, ClipboardList, Coins } from "lucide-react";
export function categoryIcon(name: string) {
  if (/commitment/i.test(name)) return ClipboardList;
  if (/transport|parking|fuel/i.test(name)) return Car;
  if (/grocer|shopping/i.test(name)) return ShoppingBag;
  if (/lifestyle/i.test(name)) return Sparkles;
  if (/entertainment/i.test(name)) return Film;
  if (/food|dining/i.test(name)) return Utensils;
  if (/salary|bank|hibah/i.test(name)) return Landmark;
  if (/gift/i.test(name)) return Gift;
  if (/income/i.test(name)) return Wallet;
  if (/rent|utilit/i.test(name)) return House;
  if (/health/i.test(name)) return HeartPulse;
  if (/insur/i.test(name)) return Shield;
  if (/interest|fee/i.test(name)) return Coins;
  return HelpCircle;
}
