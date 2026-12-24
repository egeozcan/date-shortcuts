/**
 * The names of the numbers from 32 to 100, as in "ninety days" and "forty-two days". `tens` are the names of 30, 40 and
 * so on, and `join` puts one and the name of a number from 1 to 9 together.
 */
export function largerNumbers(
  tens: readonly string[],
  units: readonly string[],
  join: (ten: string, unit: string, value: number) => string | string[],
  hundred: string | string[],
): string[][] {
  return Array.from({ length: 69 }, (_, i) => {
    const value = i + 32;
    if (value === 100) return [hundred].flat();
    const ten = tens[Math.floor(value / 10) - 3]!;
    return value % 10 === 0 ? [ten] : [join(ten, units[(value % 10) - 1]!, value)].flat();
  });
}
