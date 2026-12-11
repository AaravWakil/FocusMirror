import random
import json
import time


class SensorSimulator:

    def get_reading(self):

        return {
            "lux": round(random.uniform(80, 450), 1),
            "motion": random.choice([0, 0, 0, 1]),
            "source": "simulator"
        }


class ESP32Sensor:

    def __init__(self, port="COM3", baudrate=115200):

        self.port = port
        self.baudrate = baudrate

    def get_reading(self):

        try:
            import serial

            with serial.Serial(
                self.port,
                self.baudrate,
                timeout=3
            ) as connection:

                time.sleep(2)

                line = connection.readline().decode(
                    "utf-8",
                    errors="replace"
                ).strip()

            data = json.loads(line)

            if "lux" not in data:
                raise ValueError("Missing lux reading")

            return {
                "lux": data["lux"],
                "motion": data.get("motion"),
                "source": "esp32"
            }

        except Exception as error:

            raise RuntimeError(
                f"ESP32 connection failed: {error}"
            )


def get_sensor_reading(mode="simulator", port="COM3"):

    if mode == "esp32":

        sensor = ESP32Sensor(port)

    else:

        sensor = SensorSimulator()

    return sensor.get_reading()