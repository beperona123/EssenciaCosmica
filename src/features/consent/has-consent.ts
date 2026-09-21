import { cookies } from 'next/headers';
import { ConsentCategoriesSchema, type ConsentCategories } from './consent.schema';

export async function hasConsent(category: keyof ConsentCategories): Promise<boolean> {
  try {
    const cookieStore = await cookies();
    const consentCookie = cookieStore.get('consent');
    
    if (!consentCookie?.value) {
      return false;
    }

    const parsed = ConsentCategoriesSchema.parse(JSON.parse(consentCookie.value));
    return parsed[category] === true;
  } catch (error) {
    return false;
  }
}
