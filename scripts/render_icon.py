"""Render Soartrace's SVG geometry as native and web icon assets.

Requires Pillow and NumPy. Run this script from any working directory.
"""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from icon_geometry import (
    BACKGROUND_COLOR_STR,
    CANVAS_SIZE_INT,
    GLIDER_POLYGONS_TUPLE,
    MARK_COLOR_STR,
    Point,
    calculate_trail_point,
    create_icon_svg,
    rotate_glider_point,
)

PROJECT_ROOT_PATH = Path(__file__).resolve().parents[1]
RASTER_UPSCALE_FACTOR_INT = 2
TRAIL_SAMPLE_COUNT_INT = 600
TRAIL_WIDTH_INT = 22
TRAIL_MAX_OPACITY_FLOAT = 0.72
ICON_OUTPUT_PATHS_TUPLE = (
    "assets/icon.png",
    "iphone-web/dist/icon.png",
    "iphone-web/expo-host/assets/soartrace-icon.png",
)


def scale_icon_point(
    point_tuple: Point,
    icon_scale_float: float,
) -> tuple[int, int]:
    """Scale a point around the center into raster pixels.

    Args: point_tuple is in SVG space; icon_scale_float is the scale.
    Returns: The horizontal and vertical raster coordinates.
    Warning: Coordinates are not clipped to the image bounds.
    """
    canvas_center_float = CANVAS_SIZE_INT / 2
    scaled_horizontal_int = round(
        ((point_tuple[0] - canvas_center_float) * icon_scale_float
         + canvas_center_float) * RASTER_UPSCALE_FACTOR_INT
    )
    scaled_vertical_int = round(
        ((point_tuple[1] - canvas_center_float) * icon_scale_float
         + canvas_center_float) * RASTER_UPSCALE_FACTOR_INT
    )
    return scaled_horizontal_int, scaled_vertical_int


def create_trail_mask(icon_scale_float: float) -> Image.Image:
    """Draw an opaque curved trail before applying its fade.

    Args: icon_scale_float controls the icon's size on the canvas.
    Returns: A grayscale mask at enlarged raster resolution.
    Warning: Keep the sample count high enough for a smooth curve.
    """
    raster_size_int = CANVAS_SIZE_INT * RASTER_UPSCALE_FACTOR_INT
    trail_mask_image = Image.new("L", (raster_size_int,) * 2, 0)
    trail_draw_object = ImageDraw.Draw(trail_mask_image)
    trail_points_list = [
        scale_icon_point(
            calculate_trail_point(sample_index_int / TRAIL_SAMPLE_COUNT_INT),
            icon_scale_float,
        )
        for sample_index_int in range(TRAIL_SAMPLE_COUNT_INT + 1)
    ]
    trail_width_int = round(
        TRAIL_WIDTH_INT * icon_scale_float * RASTER_UPSCALE_FACTOR_INT
    )
    trail_draw_object.line(
        trail_points_list,
        fill=255,
        width=trail_width_int,
        joint="curve",
    )
    trail_radius_int = trail_width_int // 2
    for endpoint_tuple in (trail_points_list[0], trail_points_list[-1]):
        trail_draw_object.ellipse(
            (
                endpoint_tuple[0] - trail_radius_int,
                endpoint_tuple[1] - trail_radius_int,
                endpoint_tuple[0] + trail_radius_int,
                endpoint_tuple[1] + trail_radius_int,
            ),
            fill=255,
        )
    return trail_mask_image


def create_trail_layer(icon_scale_float: float) -> Image.Image:
    """Apply a transparent fade along the flight trail.

    Args: icon_scale_float controls the icon's size on the canvas.
    Returns: An RGBA trail layer at enlarged raster resolution.
    Warning: Temporary NumPy arrays scale with the canvas area.
    """
    raster_size_int = CANVAS_SIZE_INT * RASTER_UPSCALE_FACTOR_INT
    trail_mask_image = create_trail_mask(icon_scale_float)
    start_array = np.array(
        scale_icon_point(calculate_trail_point(0), icon_scale_float),
        dtype=np.float32,
    )
    end_array = np.array(
        scale_icon_point(calculate_trail_point(1), icon_scale_float),
        dtype=np.float32,
    )
    row_grid_array, column_grid_array = np.ogrid[
        :raster_size_int, :raster_size_int
    ]
    direction_array = end_array - start_array
    progress_array = (
        (column_grid_array - start_array[0]) * direction_array[0]
        + (row_grid_array - start_array[1]) * direction_array[1]
    ) / float(np.sum(direction_array**2))
    opacity_array = (
        np.asarray(trail_mask_image, dtype=np.float32)
        * np.clip(progress_array, 0, 1) ** 1.4
        * TRAIL_MAX_OPACITY_FLOAT
    ).astype(np.uint8)
    trail_image = Image.new("RGBA", (raster_size_int,) * 2, MARK_COLOR_STR)
    trail_image.putalpha(Image.fromarray(opacity_array, "L"))
    return trail_image


def render_icon(
    icon_scale_float: float,
    solid_background_bool: bool,
) -> Image.Image:
    """Render the glider and trail into an antialiased icon.

    Args: icon_scale_float sets size; solid_background_bool adds navy.
    Returns: A 1024-pixel RGBA icon.
    Warning: Android adaptive foregrounds require transparency.
    """
    raster_size_int = CANVAS_SIZE_INT * RASTER_UPSCALE_FACTOR_INT
    background_value = (
        BACKGROUND_COLOR_STR if solid_background_bool else (0, 0, 0, 0)
    )
    canvas_image = Image.new("RGBA", (raster_size_int,) * 2, background_value)
    canvas_image.alpha_composite(create_trail_layer(icon_scale_float))
    shape_draw_object = ImageDraw.Draw(canvas_image)
    for polygon_tuple in GLIDER_POLYGONS_TUPLE:
        polygon_points_list = [
            scale_icon_point(rotate_glider_point(point_tuple), icon_scale_float)
            for point_tuple in polygon_tuple
        ]
        shape_draw_object.polygon(polygon_points_list, fill=MARK_COLOR_STR)
    return canvas_image.resize(
        (CANVAS_SIZE_INT,) * 2,
        Image.Resampling.LANCZOS,
    )


def main() -> None:
    """Write the SVG and four PNG icons from the shared geometry.

    Args: None.
    Returns: None.
    Warning: Existing generated icon assets are replaced.
    """
    svg_output_path = PROJECT_ROOT_PATH / "assets" / "soartrace-mark.svg"
    svg_output_path.write_text(create_icon_svg(), encoding="utf-8")
    solid_icon_image = render_icon(1.0, True).convert("RGB")
    for relative_path_str in ICON_OUTPUT_PATHS_TUPLE:
        solid_icon_image.save(
            PROJECT_ROOT_PATH / relative_path_str,
            "PNG",
            optimize=True,
        )
    adaptive_icon_image = render_icon(0.8, False)
    adaptive_icon_image.save(
        PROJECT_ROOT_PATH / "assets" / "adaptive-icon.png",
        "PNG",
        optimize=True,
    )


if __name__ == "__main__":
    main()
