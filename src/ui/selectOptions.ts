export interface SelectOption {
  label: string;
  value: string;
}
export function filterSelectOptions(options: SelectOption[], query: string, selected: string) {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = options.filter((option) =>
    terms.every((term) => option.label.toLocaleLowerCase().includes(term)),
  );
  const current = options.find((option) => option.value === selected);
  return {
    matches: matches.length,
    options:
      current && !matches.some((option) => option.value === current.value)
        ? [current, ...matches]
        : matches,
  };
}
