import { BrowserRouter, Routes, Route } from 'react-router-dom';
import { Layout } from '../components/layout/Layout';
import { RutaProtegida } from '../components/auth/RutaProtegida';
import { LoginPage } from '../pages/LoginPage';
import { RegistroPage } from './../pages/RegistroPage';
import { RecuperarPasswordPage } from './../pages/RecuperarPasswordPage';
import { RestablecerPasswordPage } from '../pages/RestablecerPasswordPage';
import { UsuariosPage } from '../pages/UsuariosPage';
import { UsuarioDetallePage } from '../pages/UsuarioDetallePage';
import { HomePage } from '../pages/HomePage';
import { PrestadoresPage } from '../pages/PrestadoresPage';
import { PrestadorDetallePage } from '../pages/PrestadorDetallePage';
import { ComoFuncionaPage } from '../pages/ComoFuncionaPage';
import { GarantiaPage } from '../pages/GarantiaPage';
import { PanelProPage } from '../pages/PanelProPage';

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout />}>
          {/* Rutas públicas */}
          <Route path="/login" element={<LoginPage />} />
          <Route path="/registro" element={<RegistroPage />} />
          <Route path="/recuperar-password" element={<RecuperarPasswordPage />} />
          <Route path="/restablecer-password" element={<RestablecerPasswordPage />} />
          <Route path="/" element={<HomePage />} />
          <Route path="/prestadores" element={<PrestadoresPage />} />
          <Route path="/prestadores/catalogo" element={<PrestadoresPage vistaInicial="catalogo" />} />
          <Route path="/prestadores/:id" element={<PrestadorDetallePage />} />
          <Route path="/como-funciona" element={<ComoFuncionaPage />} />
          <Route path="/garantia" element={<GarantiaPage />} />
          <Route path="/panel-pro" element={<PanelProPage />} />

          {/* Rutas privadas */}
          <Route element={<RutaProtegida rolesPermitidos={['ADMIN']} />}>
            <Route path="/usuarios" element={<UsuariosPage />} />
          </Route>
          <Route element={<RutaProtegida />}>
            <Route path="/usuarios/:id" element={<UsuarioDetallePage />} />
          </Route>
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

export default App;