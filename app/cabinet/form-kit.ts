// Общее для форм кабинета: как показать число и как привести к полю.

/** «50000» → «50 000»: лишний ноль виден глазом. Непонятное не трогаем. */
export const spaced = (v: string) => {
  const s = v.replace(/\s/g, '');
  const m = /^(\d+)([.,]\d+)?$/.exec(s);
  return m ? m[1].replace(/\B(?=(\d{3})+$)/g, ' ') + (m[2] ?? '') : v;
};

/* Не число — браузер скажет об этом у самого поля. Раньше «50к»
   сохранялось пустым, и агент об этом не узнавал. */
export const NUMBER = { pattern: '[\\d\\s]+([.,]\\d{1,2})?', title: 'Только число, например 50 000' };

/** К полю, которого не хватает: по середине экрана, а не под полосой. */
export const goTo = (id: string) => {
  const el = document.getElementById(id);
  (el?.closest('.field') ?? el)?.scrollIntoView({ block: 'center' });
  el?.focus({ preventScroll: true });
};
