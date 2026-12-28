import { LegalText } from '../LegalText';
import { DELETION_EN, DELETION_RU } from '@/lib/legal';

/** Как удалить свои данные. Адрес указан в настройках приложения Meta. */
export const metadata = { title: 'Удаление данных' };

export default function DataDeletion() {
  return (
    <LegalText
      titleRu="Как удалить ваши данные"
      titleEn="How to delete your data"
      ru={DELETION_RU}
      en={DELETION_EN}
    />
  );
}
