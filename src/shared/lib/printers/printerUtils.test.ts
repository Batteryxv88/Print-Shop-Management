import { describe, expect, it } from 'vitest';
import { canonicalModel } from './printerUtils';

const known = ['AccurioPress C3070', 'Versant 180'];

describe('canonicalModel', () => {
    it('returns the stored spelling when the case differs', () => {
        expect(canonicalModel('accuriopress c3070', known)).toBe(
            'AccurioPress C3070'
        );
    });

    it('trims spaces and still matches the stored model', () => {
        expect(canonicalModel('  Versant 180  ', known)).toBe('Versant 180');
    });

    it('keeps a new model as typed, without extra spaces', () => {
        expect(canonicalModel('  bizhub C258  ', known)).toBe('bizhub C258');
    });

    it('returns an empty string for a blank model', () => {
        expect(canonicalModel('   ', known)).toBe('');
    });

    it('does not treat a different spacing inside the name as the same model', () => {
        expect(canonicalModel('AccurioPress  C3070', known)).toBe(
            'AccurioPress  C3070'
        );
    });
});
