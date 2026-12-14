import { LegalText } from '../LegalText';
import { PRIVACY_EN, PRIVACY_RU } from '@/lib/legal';

/** Политика конфиденциальности. Адрес указан в настройках приложения Meta. */
export const metadata = { title: 'Политика конфиденциальности' };

export default function Privacy() {
  return (
    <LegalText
      titleRu="Политика конфиденциальности"
      titleEn="Privacy Policy"
      ru={PRIVACY_RU}
      en={PRIVACY_EN}
    />
  );
}
