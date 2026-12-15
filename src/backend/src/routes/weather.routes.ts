import express from 'express';
import WeatherController from '../controllers/weather.controllers.js';

const weatherRouter = express.Router();

weatherRouter.get('/', WeatherController.getBayWeather);

export default weatherRouter;
