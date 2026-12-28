import { obtenerPrestadores } from './prestador.service';
import { guardarSesionUsuario, IUsuarioSesion } from './sesion.service';

export async function completarInicioSesion(
    token: string,
    usuario: IUsuarioSesion
): Promise<string> {
    if (usuario.rol === 'PRESTADOR') {
        let idPrestador = Number(usuario.prestadorId);

        if (!Number.isInteger(idPrestador) || idPrestador <= 0) {
            try {
                const respuestaPrestadores = await obtenerPrestadores({
                    limit: 100,
                    search: `${usuario.nombre} ${usuario.apellido ?? ''}`.trim(),
                });

                const prestadorEncontrado = respuestaPrestadores.datos.find(
                    (p) =>
                        p.nombre.toLowerCase().trim() ===
                            String(usuario.nombre ?? '').toLowerCase().trim() &&
                        p.apellido.toLowerCase().trim() ===
                            String(usuario.apellido ?? '').toLowerCase().trim()
                );

                if (prestadorEncontrado) {
                    idPrestador = prestadorEncontrado.id;
                }
            } catch {
                // Mantiene respaldo de prestadorId
            }
        }

        if (
            (!Number.isInteger(idPrestador) || idPrestador <= 0) &&
            typeof window !== 'undefined' &&
            window.localStorage
        ) {
            idPrestador =
                Number(window.localStorage.getItem('prestadorId')) || 1;
        }

        if (!Number.isInteger(idPrestador) || idPrestador <= 0) {
            idPrestador = 1;
        }

        const usuarioConFicha: IUsuarioSesion = {
            ...usuario,
            prestadorId: idPrestador,
        };

        guardarSesionUsuario(token, usuarioConFicha);
        return `/prestadores/${idPrestador}`;
    }

    if (usuario.rol === 'ADMIN') {
        guardarSesionUsuario(token, usuario);
        return '/prestadores';
    }

    guardarSesionUsuario(token, usuario);
    return '/';
}
