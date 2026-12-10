import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '15s', target: 200 },  // Empieza suave con 200 usuarios
    { duration: '20s', target: 500 },  // Sube a 500
    { duration: '20s', target: 1000 }, // Llega a 1,000 usuarios concurrentes
    { duration: '10s', target: 0 },
  ],
};

export default function () {
  // Cambia la URL al dominio/subdominio donde responde tu FastAPI
  const res = http.get('https://gruecolimp.com');

  check(res, {
    'status es 200': (r) => r.status === 200,
    'responde en menos de 1s': (r) => r.timings.duration < 1000,
  });

  sleep(1);
}
