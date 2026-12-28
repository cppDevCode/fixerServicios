import { type ReactNode, useEffect } from 'react';
import { Navigate, Outlet } from 'react-router-dom';
import {
    cerrarSesionUsuario,
    evaluarAccesoRuta,
    tieneSesionEnStorage,
    type RolUsuario,
} from '../../services/sesion.service';

export interface RutaProtegidaProps {
    rolesPermitidos?: RolUsuario[];
    children?: ReactNode;
}

export function RutaProtegida({
    rolesPermitidos,
    children,
}: RutaProtegidaProps) {
    const resultado = evaluarAccesoRuta(rolesPermitidos);
    const debeLimpiarSesion = !resultado.permitido && resultado.limpiarSesion;

    useEffect(() => {
        if (debeLimpiarSesion && tieneSesionEnStorage()) {
            cerrarSesionUsuario();
        }
    }, [debeLimpiarSesion]);

    if (!resultado.permitido) {
        return <Navigate to={resultado.redirigirA} replace />;
    }

    return children ? <>{children}</> : <Outlet />;
}
