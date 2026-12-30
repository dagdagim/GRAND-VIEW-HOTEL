import { and, Column, ilike, or, SQL } from 'drizzle-orm';

/** Text typed by a user, safe inside a LIKE pattern. */
const escaped = (text: string): string => text.trim().replace(/[\\%_]/g, '\\$&');

export const contains = (column: Column, text: string): SQL => ilike(column, `%${escaped(text)}%`);

/** The same text, in capitals or not. */
export const sameText = (column: Column, text: string): SQL => ilike(column, escaped(text));

/** Every word must be found in one of the columns, so "Dawit Tadesse" finds the full name. */
export const matchesWords = (search: string, columns: Column[]): SQL | undefined =>
  and(
    ...search
      .trim()
      .split(/\s+/)
      .slice(0, 4)
      .map((word) => or(...columns.map((column) => contains(column, word))))
  );

/** Postgres refused a second row where only one may exist. */
export const isDuplicate = (error: any): boolean => (error?.cause?.code ?? error?.code) === '23505';
