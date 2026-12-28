import { runForecastTask, type ForecastTask } from './forecastTask';

// Only calculation inputs enter this worker. No session or repository is available here.
self.onmessage = (event: MessageEvent<ForecastTask>) => {
  self.postMessage(runForecastTask(event.data));
};
