-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "RolUsuario" AS ENUM ('USUARIO', 'PRESTADOR', 'ADMIN');

-- CreateEnum
CREATE TYPE "TipoTokenSeguridad" AS ENUM ('OTP_REGISTRO', 'OTP_LOGIN', 'RESET_PASSWORD');

-- CreateTable
CREATE TABLE "ubicaciones" (
    "id" SERIAL NOT NULL,
    "pais" TEXT NOT NULL DEFAULT 'Argentina',
    "provincia" TEXT NOT NULL,
    "localidad" TEXT NOT NULL,
    "codigo_postal" TEXT NOT NULL,
    "radio" INTEGER NOT NULL DEFAULT 10,

    CONSTRAINT "ubicaciones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "categorias" (
    "id" SERIAL NOT NULL,
    "slug" TEXT NOT NULL,
    "nombre" TEXT NOT NULL,

    CONSTRAINT "categorias_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "prestadores" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "apellido" TEXT NOT NULL,
    "foto_url" TEXT,
    "matricula" TEXT,
    "anios_experiencia" INTEGER NOT NULL DEFAULT 0,
    "acerca_de" TEXT NOT NULL DEFAULT '',
    "ofrece_garantia" BOOLEAN NOT NULL DEFAULT false,
    "categoria_id" INTEGER NOT NULL,
    "ubicacion_id" INTEGER,
    "telefono_cod_pais" TEXT NOT NULL DEFAULT '+54',
    "telefono_cod_area" TEXT NOT NULL DEFAULT '11',
    "telefono_nro" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "prestadores_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usuarios" (
    "id" SERIAL NOT NULL,
    "nombre" TEXT NOT NULL,
    "apellido" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "password_hash" TEXT NOT NULL,
    "rol" "RolUsuario" NOT NULL DEFAULT 'USUARIO',
    "email_verificado" BOOLEAN NOT NULL DEFAULT false,
    "prestador_id" INTEGER,
    "ubicacion_id" INTEGER,
    "telefono_cod_pais" TEXT,
    "telefono_cod_area" TEXT,
    "telefono_nro" TEXT,
    "fecha_nacimiento" TEXT,
    "pregunta_secreta" TEXT,
    "respuesta_secreta_hash" TEXT,
    "intentos_fallidos_password" INTEGER NOT NULL DEFAULT 0,
    "bloqueado_hasta" TIMESTAMP(3),
    "debe_cambiar_password" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "usuarios_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resenas" (
    "id" SERIAL NOT NULL,
    "prestador_id" INTEGER NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "calificacion" INTEGER NOT NULL,
    "comentario" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resenas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tokens_seguridad" (
    "id" SERIAL NOT NULL,
    "usuario_id" INTEGER NOT NULL,
    "tipo" "TipoTokenSeguridad" NOT NULL,
    "codigo_hash" TEXT NOT NULL,
    "expira_en" TIMESTAMP(3) NOT NULL,
    "usado_en" TIMESTAMP(3),
    "intentos" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tokens_seguridad_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ubicaciones_provincia_localidad_idx" ON "ubicaciones"("provincia", "localidad");

-- CreateIndex
CREATE INDEX "ubicaciones_codigo_postal_idx" ON "ubicaciones"("codigo_postal");

-- CreateIndex
CREATE UNIQUE INDEX "categorias_slug_key" ON "categorias"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "categorias_nombre_key" ON "categorias"("nombre");

-- CreateIndex
CREATE INDEX "prestadores_categoria_id_idx" ON "prestadores"("categoria_id");

-- CreateIndex
CREATE INDEX "prestadores_ubicacion_id_idx" ON "prestadores"("ubicacion_id");

-- CreateIndex
CREATE INDEX "prestadores_nombre_apellido_idx" ON "prestadores"("nombre", "apellido");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_email_key" ON "usuarios"("email");

-- CreateIndex
CREATE UNIQUE INDEX "usuarios_prestador_id_key" ON "usuarios"("prestador_id");

-- CreateIndex
CREATE INDEX "usuarios_rol_idx" ON "usuarios"("rol");

-- CreateIndex
CREATE INDEX "usuarios_ubicacion_id_idx" ON "usuarios"("ubicacion_id");

-- CreateIndex
CREATE INDEX "resenas_prestador_id_idx" ON "resenas"("prestador_id");

-- CreateIndex
CREATE INDEX "resenas_usuario_id_idx" ON "resenas"("usuario_id");

-- CreateIndex
CREATE INDEX "resenas_calificacion_idx" ON "resenas"("calificacion");

-- CreateIndex
CREATE INDEX "resenas_created_at_idx" ON "resenas"("created_at");

-- CreateIndex
CREATE INDEX "tokens_seguridad_usuario_id_tipo_idx" ON "tokens_seguridad"("usuario_id", "tipo");

-- CreateIndex
CREATE INDEX "tokens_seguridad_codigo_hash_idx" ON "tokens_seguridad"("codigo_hash");

-- AddForeignKey
ALTER TABLE "prestadores" ADD CONSTRAINT "prestadores_categoria_id_fkey" FOREIGN KEY ("categoria_id") REFERENCES "categorias"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "prestadores" ADD CONSTRAINT "prestadores_ubicacion_id_fkey" FOREIGN KEY ("ubicacion_id") REFERENCES "ubicaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_prestador_id_fkey" FOREIGN KEY ("prestador_id") REFERENCES "prestadores"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "usuarios" ADD CONSTRAINT "usuarios_ubicacion_id_fkey" FOREIGN KEY ("ubicacion_id") REFERENCES "ubicaciones"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resenas" ADD CONSTRAINT "resenas_prestador_id_fkey" FOREIGN KEY ("prestador_id") REFERENCES "prestadores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resenas" ADD CONSTRAINT "resenas_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "tokens_seguridad" ADD CONSTRAINT "tokens_seguridad_usuario_id_fkey" FOREIGN KEY ("usuario_id") REFERENCES "usuarios"("id") ON DELETE CASCADE ON UPDATE CASCADE;
