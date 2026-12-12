import { opensUpward } from '../../../view/utils/dropdownDirection.ts';

describe('GH-352: сторона, в которую растёт список разделителя', () => {
    const room = { top: 100, bottom: 700 };

    test('список влезает вниз: остаётся внизу', () => {
        expect(opensUpward({ top: 300, bottom: 320 }, 300, room)).toBe(false);
    });

    test('у нижнего края колонки список растёт вверх', () => {
        expect(opensUpward({ top: 600, bottom: 620 }, 300, room)).toBe(true);
    });

    test('сверху места ещё меньше: остаётся внизу', () => {
        expect(opensUpward({ top: 150, bottom: 170 }, 600, room)).toBe(false);
    });

    test('список ровно до края колонки не переворачивается', () => {
        expect(opensUpward({ top: 400, bottom: 420 }, 300, room)).toBe(false);
    });
});
