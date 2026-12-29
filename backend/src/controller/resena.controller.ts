
import { NextFunction, Request, Response } from "express";
import { IResena } from "../interfaces/resena.interface";
import { RespuestaApi } from "../interfaces/respuestaApi.interface";
import { ErrorValidacion, ResenaService } from "../service/resena.service";

export class ResenaController {
    constructor(private readonly service = new ResenaService()) {}

    public listar = (req: Request, res: Response): void => {
        const { prestadorId, page, limit } = req.query;

        const idPrestador = prestadorId
            ? Number(prestadorId)
            : undefined;

        const { items, meta } = this.service.listar({
            prestadorId: idPrestador,
            page: page ? Number(page) : undefined,
            limit: limit ? Number(limit) : undefined
        });

        const promedio = idPrestador !== undefined
            ? this.service.obtenerRating(idPrestador)
            : undefined;

        const respuesta: RespuestaApi<IResena[]> = {
            codigo: 200,
            msj: 'Reseñas obtenidas correctamente',
            datos: items,
            meta: {
                ...meta,
                ...(promedio !== undefined ? { promedio } : {})
            }
        };

        res.status(200).json(respuesta);
    }

    public obtenerPorId = (req: Request, res: Response): void => {
        const id = Number(req.params.id);
        const resena = this.service.obtenerPorId(id);

        if (!resena) {
            res.status(404).json({
                codigo: 404,
                msj: `Reseña con id ${id} no encontrada`,
                datos: null
            });
            return;
        }

        res.status(200).json({
            codigo: 200,
            msj: 'Reseña encontrada',
            datos: resena
        });
    }

    public crear = async (
        req: Request,
        res: Response,
        next?: NextFunction
    ): Promise<void> => {
        try {
            const nueva = await this.service.crear(req.body ?? {});

            res.status(201).json({
                codigo: 201,
                msj: 'Reseña creada exitosamente',
                datos: nueva
            });
        } catch (error) {
            if (error instanceof ErrorValidacion) {
                res.status(400).json({
                    codigo: 400,
                    msj: error.message,
                    datos: null
                });
                return;
            }
            if (next) {
                next(error);
                return;
            }
            throw error;
        }
    }

    public actualizar = (req: Request, res: Response): void => {
        try {
            const id = Number(req.params.id);

            const resenaActualizada = this.service.actualizar(
                id,
                req.body ?? {}
            );

            if (!resenaActualizada) {
                res.status(404).json({
                    codigo: 404,
                    msj: `Reseña con id ${id} no encontrada`,
                    datos: null
                });
                return;
            }

            res.status(200).json({
                codigo: 200,
                msj: 'Reseña actualizada exitosamente',
                datos: resenaActualizada
            });
        } catch (error) {
            if (error instanceof ErrorValidacion) {
                res.status(400).json({
                    codigo: 400,
                    msj: error.message,
                    datos: null
                });
                return;
            }

            throw error;
        }
    }

    public eliminar = (req: Request, res: Response): void => {
        const id = Number(req.params.id);

        if (!id) {
            res.status(400).json({
                codigo: 400,
                msj: 'Se requiere un id válido para eliminar la reseña',
                datos: null
            });
            return;
        }

        const eliminada = this.service.eliminar(id);

        if (!eliminada) {
            res.status(404).json({
                codigo: 404,
                msj: `Reseña con id ${id} no encontrada`,
                datos: null
            });
            return;
        }

        res.status(200).json({
            codigo: 200,
            msj: 'Reseña eliminada exitosamente',
            datos: null
        });
    }
}
