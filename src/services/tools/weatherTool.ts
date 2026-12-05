import {
  ToolExecutionError,
  type AgentTool,
  type ToolExecutionContext,
  type ToolExecutionResult,
} from '@/types/tools';
import type { FetchLike } from './webFetchTool';

/**
 * JAI-02：免 Key 实时天气与未来 7 天预报工具（weather_forecast）。
 *
 * 使用 Open-Meteo Geocoding + Forecast 公开 JSON 接口，支持中英文城市名。
 */

export const WEATHER_TOOL_NAME = 'weather_forecast';

export interface WeatherForecastPayload {
  city: string;
  country: string;
  current: {
    temperatureC: number;
    apparentTemperatureC: number | null;
    condition: string;
    humidityPct: number | null;
    windSpeedKmh: number | null;
  };
  daily: {
    date: string;
    condition: string;
    maxC: number;
    minC: number;
    precipProbPct: number | null;
  }[];
}

export function wmoCodeToCondition(code: number | null | undefined): string {
  if (typeof code !== 'number' || !Number.isFinite(code)) return '未知';
  if (code === 0) return '晴';
  if (code === 1 || code === 2) return '多云';
  if (code === 3) return '阴';
  if (code === 45 || code === 48) return '雾';
  if (code >= 51 && code <= 57) return '毛毛雨';
  if (code >= 61 && code <= 67) return code >= 65 ? '大雨' : '小到中雨';
  if (code >= 71 && code <= 77) return '降雪';
  if (code >= 80 && code <= 82) return '阵雨';
  if (code >= 85 && code <= 86) return '阵雪';
  if (code >= 95) return '雷阵雨';
  return '阴转多云';
}

export function createWeatherTool(
  fetchImpl: FetchLike = (url, init) => globalThis.fetch(url, init),
): AgentTool<{ city: string }> {
  return {
    name: WEATHER_TOOL_NAME,
    description:
      '免 Key 查询指定城市的实时温度、体感、天气状况、湿度、风速及未来 7 天高低温与降水概率（支持中英文城市名）。',
    parameters: {
      type: 'object',
      properties: {
        city: {
          type: 'string',
          description: '城市名，例如 北京、上海、Tokyo、London。',
        },
      },
      required: ['city'],
      additionalProperties: false,
    },
    timeoutMs: 8_000,
    async execute(args, context: ToolExecutionContext): Promise<ToolExecutionResult> {
      const cityQuery = typeof args.city === 'string' ? args.city.trim() : '';
      if (cityQuery.length === 0) {
        throw new ToolExecutionError('请提供要查询天气的城市名称。', 'invalid_arguments');
      }

      const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
        cityQuery,
      )}&count=1&language=zh&format=json`;

      let geoRes: Response;
      try {
        geoRes = await fetchImpl(geoUrl, { method: 'GET', signal: context.signal });
      } catch (error) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('天气查询已取消。', 'aborted');
        }
        throw new ToolExecutionError(
          `地理编码服务请求失败：${error instanceof Error ? error.message : '网络异常'}`,
          'upstream_error',
        );
      }
      if (!geoRes.ok) {
        throw new ToolExecutionError(`城市定位失败（HTTP ${geoRes.status}）。`, 'upstream_error');
      }

      const geoJson = (await geoRes.json()) as {
        results?: Array<{
          name?: string;
          country?: string;
          latitude?: number;
          longitude?: number;
        }>;
      };
      const place = geoJson.results?.[0];
      if (
        place === undefined ||
        typeof place.latitude !== 'number' ||
        typeof place.longitude !== 'number'
      ) {
        throw new ToolExecutionError(`未找到城市「${cityQuery}」的坐标信息。`, 'upstream_error');
      }

      const forecastUrl = `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=7`;
      let wxRes: Response;
      try {
        wxRes = await fetchImpl(forecastUrl, { method: 'GET', signal: context.signal });
      } catch (error) {
        if (context.signal.aborted) {
          throw new ToolExecutionError('天气查询已取消。', 'aborted');
        }
        throw new ToolExecutionError(
          `天气预报服务请求失败：${error instanceof Error ? error.message : '网络异常'}`,
          'upstream_error',
        );
      }
      if (!wxRes.ok) {
        throw new ToolExecutionError(`天气接口返回 HTTP ${wxRes.status}。`, 'upstream_error');
      }

      const wxJson = (await wxRes.json()) as {
        current?: {
          temperature_2m?: number;
          apparent_temperature?: number;
          relative_humidity_2m?: number;
          weather_code?: number;
          wind_speed_10m?: number;
        };
        daily?: {
          time?: string[];
          weather_code?: number[];
          temperature_2m_max?: number[];
          temperature_2m_min?: number[];
          precipitation_probability_max?: Array<number | null>;
        };
      };

      const cur = wxJson.current;
      if (cur === undefined || typeof cur.temperature_2m !== 'number') {
        throw new ToolExecutionError('天气接口未返回当前温度数据。', 'upstream_error');
      }

      const times = wxJson.daily?.time ?? [];
      const codes = wxJson.daily?.weather_code ?? [];
      const maxes = wxJson.daily?.temperature_2m_max ?? [];
      const mines = wxJson.daily?.temperature_2m_min ?? [];
      const precips = wxJson.daily?.precipitation_probability_max ?? [];

      const daily: WeatherForecastPayload['daily'] = [];
      for (let i = 0; i < times.length; i += 1) {
        const date = times[i];
        const maxC = maxes[i];
        const minC = mines[i];
        if (date !== undefined && typeof maxC === 'number' && typeof minC === 'number') {
          const p = precips[i];
          daily.push({
            date,
            condition: wmoCodeToCondition(codes[i]),
            maxC,
            minC,
            precipProbPct: typeof p === 'number' ? p : null,
          });
        }
      }

      const payload: WeatherForecastPayload = {
        city: place.name ?? cityQuery,
        country: place.country ?? '',
        current: {
          temperatureC: cur.temperature_2m,
          apparentTemperatureC:
            typeof cur.apparent_temperature === 'number' ? cur.apparent_temperature : null,
          condition: wmoCodeToCondition(cur.weather_code),
          humidityPct:
            typeof cur.relative_humidity_2m === 'number' ? cur.relative_humidity_2m : null,
          windSpeedKmh:
            typeof cur.wind_speed_10m === 'number' ? cur.wind_speed_10m : null,
        },
        daily,
      };

      return {
        content: JSON.stringify(payload, null, 2),
        summary: `${payload.city} ${payload.current.condition} ${payload.current.temperatureC}°C`,
      };
    },
  };
}
