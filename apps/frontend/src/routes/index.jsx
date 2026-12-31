import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "../components/Layout";
import { RutaProtegida } from "../components/RutaProtegida";
import { Login } from "../pages/Login";
import { Registro } from "../pages/Registro";
import { Perfil } from "../pages/Perfil";
import { CambioContrasena } from "../pages/CambioContrasena";
import { Usuarios } from "../pages/Usuarios";
import { UsuarioNuevo } from "../pages/UsuarioNuevo";
import { UsuarioDetalle } from "../pages/UsuarioDetalle";
import { RecuperarContrasena } from "../pages/RecuperarContrasena";
import { RestablecerContrasena } from "../pages/RestablecerContrasena";
import { Kiosco } from "../pages/Kiosco";
import { OcupacionLaboratorio } from "../pages/OcupacionLaboratorio";
import { GestionLaboratorios } from "../pages/GestionLaboratorios";
import { Reportes } from "../pages/Reportes";
import { Reservas } from "../pages/Reservas";

export function Rutas() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/login" element={<Login />} />
        <Route path="/registro" element={<Registro />} />

        <Route
          path="/recuperar-contrasena"
          element={<RecuperarContrasena />}
        />

        <Route
          path="/restablecer-contrasena"
          element={<RestablecerContrasena />}
        />

        <Route element={<RutaProtegida />}>
          <Route path="/perfil" element={<Perfil />} />
          <Route path="/perfil/contrasena" element={<CambioContrasena />} />
        </Route>

        <Route element={<RutaProtegida tipo="TECNICO_DOCENTE" />}>
          <Route path="/ocupacion" element={<OcupacionLaboratorio />} />
          <Route path="/kiosco" element={<Kiosco />} />
          <Route path="/laboratorios" element={<GestionLaboratorios />} />
          <Route path="/reportes" element={<Reportes />} />
          <Route path="/usuarios" element={<Usuarios />} />
          <Route path="/usuarios/nuevo" element={<UsuarioNuevo />} />
          <Route path="/usuarios/:id" element={<UsuarioDetalle />} />
        </Route>

        <Route element={<RutaProtegida tipo="ESTUDIANTE" />}>
          <Route path="/reservas" element={<Reservas />} />
        </Route>

        <Route path="/" element={<Navigate to="/perfil" replace />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
