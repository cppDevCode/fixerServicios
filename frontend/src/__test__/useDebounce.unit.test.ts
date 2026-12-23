import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
    crearDebouncer,
    DEBOUNCE_BUSQUEDA_MS,
    useDebounce,
} from '../../hooks/useDebounce';

function ComponentePruebaDebounce({ termino }: { termino: string }) {
    const terminoDebounced = useDebounce(termino);
    return createElement('span', { 'data-testid': 'valor-debounced' }, terminoDebounced);
}

describe('useDebounce y crearDebouncer (300ms)', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it('define 300ms como constante estándar de debounce para búsquedas por backend', () => {
        expect(DEBOUNCE_BUSQUEDA_MS).toBe(300);
    });

    it('consolida múltiples pulsaciones rápidas y emite únicamente tras 300ms desde el último cambio', () => {
        const emisiones: string[] = [];
        const debouncer = crearDebouncer<string>((valor) => {
            emisiones.push(valor);
        });

        debouncer.disparar('p');
        vi.advanceTimersByTime(100);
        debouncer.disparar('pl');
        vi.advanceTimersByTime(150);
        debouncer.disparar('plomero');

        // A los 299ms desde la última tecla todavía no debe disparar la consulta
        vi.advanceTimersByTime(299);
        expect(emisiones).toEqual([]);

        // Al cumplir exactamente los 300ms emite solo el término final consolidado
        vi.advanceTimersByTime(1);
        expect(emisiones).toEqual(['plomero']);
    });

    it('permite cancelar un disparo pendiente al desmontar o limpiar filtros', () => {
        const callback = vi.fn();
        const debouncer = crearDebouncer<string>(callback, 300);

        debouncer.disparar('electricista');
        vi.advanceTimersByTime(200);
        debouncer.cancelar();
        vi.advanceTimersByTime(300);

        expect(callback).not.toHaveBeenCalled();
    });

    it('useDebounce retorna inmediatamente el valor inicial al montar el componente', () => {
        const html = renderToStaticMarkup(
            createElement(ComponentePruebaDebounce, { termino: 'Córdoba' })
        );

        expect(html).toContain('Córdoba');
    });
});
