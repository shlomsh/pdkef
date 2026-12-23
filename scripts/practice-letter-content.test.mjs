import { describe, expect, it } from 'vitest';
import * as letter from './practice-letter-content.mjs';

const { PERSON, PAY, FOOTER, money } = letter;
const firstPage = JSON.stringify([letter.OPENING, letter.DETAILS, PAY, letter.NOTE]);
const secondPage = JSON.stringify(letter.LEAVE);
const wholeText = firstPage + secondPage;
const timesIn = (text, value) => text.split(value).length - 1;

/** The check digit rule card and account numbers follow. */
function passesLuhn(digits) {
  const sum = [...digits].reverse().reduce((total, digit, index) => {
    const value = Number(digit) * (index % 2 ? 2 : 1);
    return total + (value > 9 ? value - 9 : value);
  }, 0);
  return sum % 10 === 0;
}

describe('the practice letter holds nobody\'s real details', () => {
  it('has an ID number from a group that is never issued', () => {
    expect(PERSON.idNumber).toMatch(/^000-\d{2}-\d{4}$/);
  });

  it('has a phone number from the range kept for fiction', () => {
    expect(PERSON.phone).toMatch(/^\(\d{3}\) 555-01\d{2}$/);
  });

  it('has an email address on a domain reserved for examples', () => {
    expect(PERSON.email).toMatch(/@example\.com$/);
  });

  it('has an account number that fails its check digit', () => {
    const digits = PERSON.account.replace(/\D/g, '');
    expect(passesLuhn('4242424242424242')).toBe(true);
    expect(passesLuhn(digits)).toBe(false);
  });

  it('says so on the page', () => {
    expect(FOOTER.disclaimer).toBe('Fictional document. No real personal data.');
  });
});

describe('the practice letter gives each Redact tool something to do', () => {
  it('repeats the name four times and the ID number twice, for Find', () => {
    expect(timesIn(wholeText, PERSON.name)).toBe(4);
    expect(timesIn(wholeText, PERSON.idNumber)).toBe(2);
  });

  it('repeats the phone number and the home address once more, on the second page, for the note under a box', () => {
    for (const value of [PERSON.phone, PERSON.address]) {
      expect(timesIn(firstPage, value)).toBe(1);
      expect(timesIn(secondPage, value)).toBe(1);
    }
  });

  it('names the person nowhere but in their name, so one search covers it all', () => {
    const [first, last] = PERSON.name.split(' ');
    const rest = wholeText.replaceAll(PERSON.name, '').toLowerCase();
    expect(rest).not.toContain(first.toLowerCase());
    expect(rest).not.toContain(last.toLowerCase());
  });

  it('keeps its author off the page, so only the file\'s details show it', () => {
    const { DOCUMENT_META, ...onThePage } = letter;
    expect(JSON.stringify(onThePage)).not.toContain(DOCUMENT_META.author);
  });

  it('writes amounts with a separator and two decimals', () => {
    expect(money(4280)).toBe('$4,280.00');
    expect(money(812.4)).toBe('$812.40');
  });
});
