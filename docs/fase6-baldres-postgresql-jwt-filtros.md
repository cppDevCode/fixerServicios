# Documento Técnico de Ingeniería: Fase 6 — Persistencia PostgreSQL con Prisma, Seguridad JWT/RBAC, Correo SMTP y Filtros SQL con Debounce

**Proyecto:** Fixer Servicios (`fixerServicios`)  
**Responsable:** Alejandro L. Baldres — *Infraestructura de Datos PostgreSQL, Migraciones y Seeders, Seguridad JWT/RBAC, Transporte SMTP y Módulo Prestadores*  
**Estado:** Implementado y Verificado (16 suites Backend / 137 tests · 7 suites Frontend / 40 tests · Integración SQL real sobre PostgreSQL 16 + Mailpit)

---

## 1. Resumen Ejecutivo

En la **Fase 6** se evolucionó la plataforma desde un prototipo con persistencia en memoria y autorización basada en cabeceras planas hacia una arquitectura productiva respaldada por **PostgreSQL 16**, **migraciones relacionales versionadas**, **control de acceso criptográfico JWT + RBAC**, **transporte SMTP real** y **búsquedas íntegramente ejecutadas en servidor con *debounce* de `300ms`**, dividida en cinco bloques técnicos:

1. **Orquestación Docker con PostgreSQL 16 y Mailpit ([`compose.yml`](../compose.yml) y [`backend/Dockerfile`](../backend/Dockerfile)):** incorporación de motor relacional con volumen persistente (`fixer_pgdata`) y `healthcheck` (`pg_isready`), servidor SMTP local con bandeja web (`http://localhost:8025`) para desarrollo/auditoría de correos, soporte OpenSSL/Prisma en imágenes Alpine Multi-Stage y plantillas `.env.example` unificadas para todo el equipo.
2. **Migraciones Versionadas en 3FN + Tabla Unificada `tokens_seguridad` y Auto-Seed ([`schema.prisma`](../backend/prisma/schema.prisma), [`migration.sql`](../backend/prisma/migrations/20261223000000_init_3fn_seguridad/migration.sql) y [`seed.ts`](../backend/prisma/seed.ts)):** materialización en PostgreSQL de las entidades `ubicaciones`, `categorias`, `prestadores`, `usuarios`, `resenas` y `tokens_seguridad` (`OTP_REGISTRO`, `OTP_LOGIN`, `RESET_PASSWORD`), junto con un seeder idempotente (`--if-empty`) que inicializa la base en el primer arranque y sincroniza secuencias `SERIAL`.
3. **Persistencia SQL Real en `Ubicacion`, `Categoria` y `Prestador`:** implementación de `PrismaUbicacionRepository`, `PrismaCategoriaRepository` y `PrismaPrestadorRepository` ejecutando `JOIN`s relacionales, cálculo agregado `AVG(calificacion)` en SQL, búsqueda insensible a tildes (`translate(lower(...))`), integridad `ON DELETE RESTRICT` (`409 Conflict`) y paginación `LIMIT`/`OFFSET` en PostgreSQL.
4. **Control de Acceso JWT (`HS256`), Roles Protegidos (RBAC) y Correo SMTP con Nodemailer:** creación de [`jwt.service.ts`](../backend/src/service/jwt.service.ts), emisión de tokens firmados reales en `/api/v1/auth/login`, middlewares estrictos `autenticarJWT` y `autorizarRoles` en [`autorizacion.middleware.ts`](../backend/src/middlewares/autorizacion.middleware.ts), protección de escritura en `/api/v1/categorias` y evolución de [`email.service.ts`](../backend/src/service/email.service.ts) con `nodemailer` y plantillas HTML/texto para credenciales temporales, códigos OTP (`REGISTRO` y `LOGIN` 2FA) y enlaces de restablecimiento de contraseña.
5. **Búsquedas por Backend con Debounce de `300ms` y Exportación `.pdf` / `.xlsx` con JWT:** creación del hook transversal [`useDebounce.ts`](../frontend/hooks/useDebounce.ts), migración de todos los filtros en memoria de [`CatalogoPrestadoresUsuario.tsx`](../frontend/components/prestadores/CatalogoPrestadoresUsuario.tsx) y [`ListadoPrestadores.tsx`](../frontend/components/prestadores/ListadoPrestadores.tsx) hacia consultas paginadas al Backend, y exportación filtrada autenticada en [`exportarCatalogo.service.ts`](../frontend/services/exportarCatalogo.service.ts).

---

## 2. Arquitectura de Contenedores y Modelo Relacional en PostgreSQL 16

### Topología Orquestada en Docker Compose

```mermaid
flowchart LR
    subgraph Cliente["Navegador"]
        USR["SPA React 18 (:5173)"]
        MPUI["Bandeja Web Mailpit (:8025)"]
    end

    subgraph RedDocker["Red Docker Compose (fixerServicios)"]
        FE["fixer_frontend (Vite / Nginx)"]
        BE["fixer_backend (Node 20 + Express + Prisma)"]
        PG[("fixer_postgres (PostgreSQL 16 Alpine :5432)")]
        MP["fixer_mailpit (SMTP :1025 / HTTP :8025)"]
    end

    USR -->|"useDebounce(300ms) + Bearer JWT"| FE
    FE -->|"Proxy /api/v1"| BE
    BE -->|"Prisma ORM + Migraciones + Seed"| PG
    BE -->|"Nodemailer SMTP"| MP
    MPUI --> MP
```

### Esquema Entidad-Relación Materializado en PostgreSQL (3FN + Seguridad)

```mermaid
erDiagram
    CATEGORIAS ||--o{ PRESTADORES : "clasifica (ON DELETE RESTRICT)"
    UBICACIONES |o--o{ PRESTADORES : "zona de cobertura (ON DELETE SET NULL)"
    UBICACIONES |o--o{ USUARIOS : "residencia (ON DELETE SET NULL)"
    PRESTADORES |o--o| USUARIOS : "cuenta vinculada (ON DELETE SET NULL)"
    PRESTADORES ||--o{ RESENAS : "recibe (ON DELETE CASCADE)"
    USUARIOS ||--o{ RESENAS : "publica (ON DELETE CASCADE)"
    USUARIOS ||--o{ TOKENS_SEGURIDAD : "emite (ON DELETE CASCADE)"

    CATEGORIAS {
        int id PK
        string slug UK
        string nombre UK
    }
    UBICACIONES {
        int id PK
        string pais
        string provincia
        string localidad
        string codigo_postal
        int radio
    }
    PRESTADORES {
        int id PK
        int categoria_id FK
        int ubicacion_id FK
        string nombre
        string apellido
        string foto_url
        string matricula
        int anios_experiencia
        string acerca_de
        boolean ofrece_garantia
        string telefono_cod_pais
        string telefono_cod_area
        string telefono_nro
        timestamp created_at
        timestamp updated_at
    }
    USUARIOS {
        int id PK
        int prestador_id FK_UK
        int ubicacion_id FK
        string nombre
        string apellido
        string email UK
        string password_hash
        enum rol
        boolean email_verificado
        int intentos_fallidos_password
        timestamp bloqueado_hasta
        boolean debe_cambiar_password
        timestamp created_at
        timestamp updated_at
    }
    RESENAS {
        int id PK
        int prestador_id FK
        int usuario_id FK
        int calificacion
        string comentario
        timestamp created_at
    }
    TOKENS_SEGURIDAD {
        int id PK
        int usuario_id FK
        enum tipo
        string codigo_hash
        timestamp expira_en
        timestamp usado_en
        int intentos
        timestamp created_at
    }
```

### Decisiones de Ingeniería de Datos

| Decisión Técnica | Problema que Resuelve | Implementación |
| :--- | :--- | :--- |
| **Tabla unificada `tokens_seguridad`** | Evita proliferar tablas o columnas dispersas para verificación de registro, 2FA en login y recupero de contraseña. | Soporta `TipoTokenSeguridad` (`OTP_REGISTRO`, `OTP_LOGIN`, `RESET_PASSWORD`), hash del secreto (`codigo_hash`), vencimiento (`expira_en`), invalidación de un solo uso (`usado_en`) y contador anti-fuerza bruta (`intentos`). |
| **Sincronización de secuencias `SERIAL` post-seed** | Insertar IDs explícitos (`1..16`, `1..30`) en PostgreSQL deja la secuencia `SERIAL` en `1`, provocando `Unique constraint failed on (id)` en la primera alta por API. | `sincronizarSecuenciasSerial()` en [`seed.ts`](../backend/prisma/seed.ts) ejecuta `setval(pg_get_serial_sequence(...), MAX(id) + 1, false)` sobre las 6 tablas tras cada poblado. |
| **Auto-seed condicional `--if-empty` en Docker** | Ejecutar `upsert` incondicional en cada reinicio del contenedor sobrescribiría ediciones o bajas realizadas por el usuario durante la sesión previa. | `pnpm run db:seed -- --if-empty` verifica `prisma.categoria.count()`; inicializa datos semilla únicamente cuando la base está vacía y preserva intacto el estado persistido en reinicios posteriores. |
| **Búsqueda SQL insensible a tildes sin extensiones de superusuario** | En PostgreSQL estándar `'Gómez' ILIKE '%gomez%'` evalúa a `false`, y `CREATE EXTENSION unaccent` puede fallar en entornos gestionados sin rol `SUPERUSER`. | Uso de expresiones parametrizadas `Prisma.sql` con `translate(lower(...), 'áéíóúäëïöü', 'aeiouaeiou') LIKE ...`, logrando coincidencia exacta sin tildes y segura frente a inyección SQL. |
| **Conmutación limpia PostgreSQL / Adaptador de Test (`esPersistenciaPostgresActiva`)** | Permite que el servidor real (`development` / `production`) y las pruebas de integración SQL operen 100% contra PostgreSQL, sin romper suites unitarias rápidas sin red/Docker. | Definido en [`database.ts`](../backend/src/config/database.ts): activo por defecto fuera de `test` cuando existe `DATABASE_URL`, y activable explícitamente en suites de integración mediante `USE_POSTGRES=true`. |

---

## 3. Seguridad Backend: JWT (`HS256`), Roles Protegidos (RBAC) y Correo SMTP

```mermaid
sequenceDiagram
    autonumber
    actor Cliente as Frontend SPA
    participant Auth as POST /api/v1/auth/login
    participant JWT as JwtService (HS256)
    participant MW as autenticarJWT / autorizarRoles
    participant Ctrl as PrestadorController / CategoriaController
    participant DB as PostgreSQL 16
    participant SMTP as EmailService (Nodemailer -> Mailpit)

    Cliente->>Auth: Credenciales { email, password }
    Auth->>JWT: firmarToken({ id, email, rol, prestadorId, debeCambiarPassword })
    JWT-->>Cliente: JWT compacto firmado (Authorization: Bearer <token>)

    Cliente->>MW: POST /api/v1/prestadores (Bearer JWT + datos profesional)
    MW->>JWT: verificarToken(token)
    alt Token ausente, malformado, adulterado o expirado
        MW-->>Cliente: 401 Unauthorized
    else Rol distinto de ADMIN
        MW-->>Cliente: 403 Forbidden
    else Token válido con rol ADMIN
        MW->>Ctrl: req.usuario = { id, email, rol: 'ADMIN' }
        Ctrl->>DB: INSERT prestador + ubicación + usuario PRESTADOR
        Ctrl->>SMTP: enviarCredencialesTemporales(email, passwordTemporal)
        SMTP-->>Cliente: 201 Created + correo entregado en Mailpit (:8025)
    end
```

### Componentes de Seguridad y Correo Incorporados

1. **Servicio Criptográfico JWT ([`jwt.service.ts`](../backend/src/service/jwt.service.ts)):**
   - Firma tokens con algoritmo `HS256`, secreto configurable por `JWT_SECRET` (obligatorio en producción) y vigencia `JWT_EXPIRES_IN` (`8h` por defecto).
   - Valida estructura compacta de 3 segmentos, firma e integridad de *claims* (`sub`, `rol`, `prestadorId`, `debeCambiarPassword`), tipando los fallos mediante `ErrorAutenticacionJwt` (`TOKEN_AUSENTE`, `TOKEN_MALFORMADO`, `TOKEN_EXPIRADO`, `TOKEN_INVALIDO` → `HTTP 401`).
2. **Middlewares RBAC ([`autorizacion.middleware.ts`](../backend/src/middlewares/autorizacion.middleware.ts)):**
   - `autenticarJWT`: middleware estricto que exige `Authorization: Bearer <jwt>` válido e inyecta `req.usuario` tipado en `Express.Request`.
   - `autorizarRoles(...rolesPermitidos)`: middleware RBAC reutilizable por los 3 módulos que bloquea con `HTTP 403` cualquier rol fuera de la lista blanca autorizada.
   - `verificarPermisoAdminCategorias`: protege `POST`, `PUT` y `DELETE` en [`categoria.route.ts`](../backend/src/route/categoria.route.ts) exigiendo rol `ADMIN`.
   - `verificarPermisoEditarPrestador`: consulta en PostgreSQL (`prisma.usuario`) el estado vivo de bloqueo temporal (`bloqueadoHasta` → `423 Locked`) y cambio obligatorio de clave (`debeCambiarPassword` → `403 Forbidden`), sanitizando cualquier intento de modificar manualmente `ratingPromedio`.
3. **Transporte SMTP Real y Plantillas Transaccionales ([`email.service.ts`](../backend/src/service/email.service.ts)):**
   - Integra `nodemailer` configurable mediante `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS` y `EMAIL_FROM` (conectado automáticamente a `mailpit:1025` en Docker Compose).
   - Incorpora `generarCodigoOtpNumerico(6)` con `crypto.randomInt` y tres plantillas HTML/texto listas para toda la aplicación:
     - `enviarCredencialesTemporales(...)` (`tipo: 'CREDENCIALES'`).
     - `enviarCodigoOtp({ destinatario, nombre, codigo, proposito: 'REGISTRO' | 'LOGIN', minutosValidez })` (`OTP_REGISTRO` y `OTP_LOGIN`).
     - `enviarLinkRecuperacion({ destinatario, nombre, linkReset, minutosValidez })` (`RECUPERACION_PASSWORD`).

---

## 4. Filtrado SQL en Backend, Debounce de `300ms` y Exportación `.pdf` / `.xlsx`

### Consulta Agregada y Filtrado en PostgreSQL (`GET /api/v1/prestadores`)

`PrismaPrestadorRepository.listarPaginado` ([`prestador.repository.ts`](../backend/src/repository/prestador.repository.ts)) resuelve en una única consulta relacional en PostgreSQL la proyección enriquecida y todos los filtros del catálogo público y de la tabla administrativa:

- **Joins y agregación dinámica:** `prestadores INNER JOIN categorias LEFT JOIN ubicaciones LEFT JOIN resenas` agrupando por `p.id, c.id, u.id` y calculando `ROUND(AVG(r.calificacion)::numeric, 1)` en tiempo real.
- **Parámetros soportados por Backend ([`filtro.prestador.interface.ts`](../backend/src/interfaces/filtro.prestador.interface.ts)):**
  - `search`: búsqueda insensible a tildes y mayúsculas sobre `nombre`, `apellido`, `nombre || ' ' || apellido`, `acerca_de`, `matricula`, `categoria.nombre` y `ubicacion.localidad`.
  - `rubro`: resuelve por `id` numérico, `slug` o `nombre` de categoría.
  - `provincia` y `localidad`: coincidencia geográfica normalizada sobre `ubicaciones`.
  - `matriculado` (`true` / `false`): filtra en SQL profesionales con matrícula registrada (`p.matricula IS NOT NULL AND btrim(p.matricula) <> ''`) o sin matrícula.
  - `garantia` (`true` / `false`): filtra en SQL por `p.ofrece_garantia`.
  - `ratingMin` (ej. `4.8`): aplica cláusula `HAVING COALESCE(ROUND(AVG(r.calificacion)::numeric, 1), 0) >= ratingMin` directamente en PostgreSQL.
  - `sortBy` y `order`: ordenamiento SQL por `ratingPromedio` (`NULLS LAST`), `aniosExperiencia`, `nombre`, `apellido` o `id`, paginado con `LIMIT` y `OFFSET`.

### Integración en Frontend con `useDebounce(300ms)` y Exportación Autenticada

1. **Hook compartido ([`useDebounce.ts`](../frontend/hooks/useDebounce.ts)):** expone `DEBOUNCE_BUSQUEDA_MS = 300`, el controlador determinista `crearDebouncer` y el hook genérico `useDebounce<T>(valor, 300)`, consolidando ráfagas de escritura para emitir una sola petición HTTP `300ms` después de la última tecla.
2. **Catálogo Público ([`CatalogoPrestadoresUsuario.tsx`](../frontend/components/prestadores/CatalogoPrestadoresUsuario.tsx)):** se eliminó el filtrado y paginado en memoria sobre lotes fijos, delegando búsqueda (`useDebounce`), rubro, localidad, matrícula, garantía, mejor calificados (`ratingMin=4.8`), ordenamiento y paginación al Backend.
3. **Tabla de Gestión y Exportación ([`ListadoPrestadores.tsx`](../frontend/components/prestadores/ListadoPrestadores.tsx) y [`exportarCatalogo.service.ts`](../frontend/services/exportarCatalogo.service.ts)):**
   - Aplica `useDebounce(search, 300)` y suma selectores de filtro por matrícula y garantía conectados al Backend.
   - `exportarCatalogoFiltradoDesdeBackend` consulta al servidor todos los registros que cumplen los filtros activos adjuntando automáticamente `Authorization: Bearer <jwt>` ([`prestador.service.ts`](../frontend/services/prestador.service.ts)) y genera la descarga en **`.pdf`** o **`.xlsx`** (`ExcelJS`), resolviendo también categorías dinámicas creadas en PostgreSQL.

---

## 5. Cobertura de Pruebas y Reproducibilidad

| Suite | Archivo | Cobertura Verificada |
| :--- | :--- | :--- |
| **JWT y RBAC (Unit + Int)** | [`backend/src/__test__/jwt.unit.test.ts`](../backend/src/__test__/jwt.unit.test.ts) | Firma/verificación `HS256`, rechazo `401` de tokens ausentes/malformados/adulterados/expirados, control de roles `403`/`200` en `autenticarJWT` y `autorizarRoles`, y emisión de JWT real en `/api/v1/auth/login`. |
| **Correo SMTP, OTP y Recupero (Unit)** | [`backend/src/__test__/email.unit.test.ts`](../backend/src/__test__/email.unit.test.ts) | Generación criptográfica de claves y códigos OTP de 6 dígitos, plantillas diferenciadas `OTP_REGISTRO` / `OTP_LOGIN` y despacho de link de recuperación por transporte SMTP inyectado. |
| **Filtros Backend + PostgreSQL 16 Real (Int)** | [`backend/src/__test__/prestador.postgres.integration.test.ts`](../backend/src/__test__/prestador.postgres.integration.test.ts) | Filtros `matriculado`, `garantia` y `ratingMin`, protección RBAC JWT en `/api/v1/categorias`, consultas SQL reales con `USE_POSTGRES=true` (`JOIN`s, `AVG`, búsqueda sin tildes), `ON DELETE RESTRICT` (`409`) y ciclo CRUD completo en PostgreSQL. |
| **Debounce `300ms` (Unit FE)** | [`frontend/src/__test__/useDebounce.unit.test.ts`](../frontend/src/__test__/useDebounce.unit.test.ts) | Consolidación de pulsaciones rápidas con *fake timers* (`299ms` vs `300ms`), cancelación al desmontar y renderizado inicial SSR. |
| **Filtros Query y Exportación JWT (Unit FE)** | [`frontend/src/__test__/prestador.filtrosExportacion.unit.test.ts`](../frontend/src/__test__/prestador.filtrosExportacion.unit.test.ts) | Serialización de `matriculado`, `garantia` y `ratingMin`, propagación de `Authorization: Bearer <jwt>` y exportación `.pdf` / `.xlsx` con categorías dinámicas. |

### Comandos de Verificación Rápida

```bash
# Levantar PostgreSQL 16 y Mailpit en Docker
docker compose up -d postgres mailpit

# Aplicar migraciones, poblar datos iniciales y ejecutar toda la suite Backend (incluyendo SQL real)
cd backend
pnpm run db:migrate:deploy
pnpm run db:seed
pnpm run lint && pnpm run build && pnpm test

# Verificar linter, build de producción y suite completa del Frontend
cd ../frontend
pnpm run lint && pnpm run build && pnpm test
```
