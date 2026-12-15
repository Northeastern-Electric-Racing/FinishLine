import express from 'express';
import MbtaController from '../controllers/mbta.controllers.js';

const mbtaRouter = express.Router();

mbtaRouter.get('/next-trains', MbtaController.getNextTrains);

export default mbtaRouter;
