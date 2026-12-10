import express from 'express';
import MbtaController from '../controllers/mbta.controllers.js';

/**
 * Public MBTA routes, read by the bay TV.
 */
const mbtaRouter = express.Router();

mbtaRouter.get('/next-trains', MbtaController.getNextTrains);

export default mbtaRouter;
