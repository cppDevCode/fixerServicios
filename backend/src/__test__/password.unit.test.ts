import { describe, expect, it } from 'vitest';
import {
    compararPassword,
    hashearPassword,
} from '../service/password.service';

describe('password.service', () => {
    it('genera un hash distinto de la contraseña original', async () => {
        const plana = 'ClaveSegura123!';
        const hash = await hashearPassword(plana);

        expect(hash).not.toBe(plana);
        expect(hash.length).toBeGreaterThan(0);
    });

    it('compararPassword devuelve true con la contraseña correcta', async () => {
        const plana = 'ClaveSegura123!';
        const hash = await hashearPassword(plana);

        const coincide = await compararPassword(plana, hash);
        expect(coincide).toBe(true);
    });

    it('compararPassword devuelve false con una contraseña incorrecta', async () => {
        const hash = await hashearPassword('ClaveSegura123!');

        const coincide = await compararPassword('OtraClave456!', hash);
        expect(coincide).toBe(false);
    });

    it('hashear dos veces la misma contraseña genera hashes distintos', async () => {
        const plana = 'ClaveSegura123!';
        const primerHash = await hashearPassword(plana);
        const segundoHash = await hashearPassword(plana);

        expect(primerHash).not.toBe(segundoHash);
    });
});
