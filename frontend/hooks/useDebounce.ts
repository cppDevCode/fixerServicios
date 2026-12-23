import { useEffect, useState } from 'react';

export const DEBOUNCE_BUSQUEDA_MS = 300;

export interface IDebouncer<T> {
    disparar: (valor: T) => void;
    cancelar: () => void;
}

/**
 * Controlador puro de debounce reutilizable y determinista para pruebas unitarias
 * y sincronización de entradas de búsqueda contra el Backend.
 */
export function crearDebouncer<T>(
    callback: (valor: T) => void,
    demoraMs: number = DEBOUNCE_BUSQUEDA_MS
): IDebouncer<T> {
    const esperaEfectiva = Math.max(0, demoraMs);
    let temporizador: ReturnType<typeof setTimeout> | null = null;

    const cancelar = (): void => {
        if (temporizador !== null) {
            clearTimeout(temporizador);
            temporizador = null;
        }
    };

    const disparar = (valor: T): void => {
        cancelar();
        temporizador = setTimeout(() => {
            temporizador = null;
            callback(valor);
        }, esperaEfectiva);
    };

    return { disparar, cancelar };
}

/**
 * Hook React compartido para aplicar un debounce estándar de 300ms
 * sobre términos de búsqueda y filtros ejecutados en el Backend.
 */
export function useDebounce<T>(
    valor: T,
    demoraMs: number = DEBOUNCE_BUSQUEDA_MS
): T {
    const [valorDebounced, setValorDebounced] = useState<T>(valor);

    useEffect(() => {
        const debouncer = crearDebouncer<T>(setValorDebounced, demoraMs);
        debouncer.disparar(valor);

        return () => {
            debouncer.cancelar();
        };
    }, [valor, demoraMs]);

    return valorDebounced;
}
