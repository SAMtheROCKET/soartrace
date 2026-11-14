"""Define the soaring glider geometry shared by SVG and PNG assets."""

from __future__ import annotations

import math
from typing import TypeAlias

Point: TypeAlias = tuple[float, float]
Polygon: TypeAlias = tuple[Point, ...]

CANVAS_SIZE_INT = 1024
BACKGROUND_COLOR_STR = "#081d27"
MARK_COLOR_STR = "#f5faf7"
GLIDER_CENTER_POINT_TUPLE: Point = (560, 400)
GLIDER_ANGLE_RADIANS_FLOAT = math.radians(27)
TRAIL_CONTROL_POINTS_TUPLE: tuple[Point, Point, Point, Point] = (
    (150, 836), (306, 850), (344, 669), (482, 562)
)
WING_POINTS_TUPLE: Polygon = (
    (-356, -11), (-364, 3), (-358, 17), (-342, 23), (-250, 25),
    (-120, 31), (-26, 42), (26, 42), (120, 31), (250, 25),
    (342, 23), (358, 17), (364, 3), (356, -11), (235, -10),
    (110, -8), (0, -12), (-110, -8), (-235, -10),
)
FUSELAGE_POINTS_TUPLE: Polygon = (
    (0, -181), (-7, -165), (-13, -129), (-17, -48), (-14, 34),
    (-10, 113), (-5, 167), (0, 185), (5, 167), (10, 113),
    (14, 34), (17, -48), (13, -129), (7, -165),
)
TAILPLANE_POINTS_TUPLE: Polygon = (
    (-110, 143), (-116, 151), (-111, 161), (-22, 163),
    (0, 171), (22, 163), (111, 161), (116, 151),
    (110, 143), (22, 146), (0, 144), (-22, 146),
)
GLIDER_POLYGONS_TUPLE = (
    FUSELAGE_POINTS_TUPLE, WING_POINTS_TUPLE, TAILPLANE_POINTS_TUPLE
)


def calculate_trail_point(progress_float: float) -> Point:
    """Return a point on the cubic trail.

    Args: progress_float is the path fraction from zero to one.
    Returns: The horizontal and vertical icon coordinates.
    Warning: Values outside the unit interval extrapolate the curve.
    """
    remaining_float = 1 - progress_float
    (
        start_point_tuple,
        first_control_tuple,
        second_control_tuple,
        end_point_tuple,
    ) = TRAIL_CONTROL_POINTS_TUPLE
    weights_tuple = (
        remaining_float**3,
        3 * remaining_float**2 * progress_float,
        3 * remaining_float * progress_float**2,
        progress_float**3,
    )
    control_points_tuple = (
        start_point_tuple,
        first_control_tuple,
        second_control_tuple,
        end_point_tuple,
    )
    horizontal_float = sum(
        weight_float * point_tuple[0]
        for weight_float, point_tuple in zip(
            weights_tuple,
            control_points_tuple,
        )
    )
    vertical_float = sum(
        weight_float * point_tuple[1]
        for weight_float, point_tuple in zip(
            weights_tuple,
            control_points_tuple,
        )
    )
    return horizontal_float, vertical_float


def rotate_glider_point(local_point_tuple: Point) -> Point:
    """Rotate a glider vertex into icon space.

    Args: local_point_tuple is relative to the glider center.
    Returns: A rotated point on the icon canvas.
    Warning: Image coordinates increase downward.
    """
    cosine_float = math.cos(GLIDER_ANGLE_RADIANS_FLOAT)
    sine_float = math.sin(GLIDER_ANGLE_RADIANS_FLOAT)
    horizontal_float, vertical_float = local_point_tuple
    return (
        GLIDER_CENTER_POINT_TUPLE[0]
        + cosine_float * horizontal_float
        - sine_float * vertical_float,
        GLIDER_CENTER_POINT_TUPLE[1]
        + sine_float * horizontal_float
        + cosine_float * vertical_float,
    )


def format_polygon_points(polygon_tuple: Polygon) -> str:
    """Format a polygon for the SVG points attribute.

    Args: polygon_tuple contains ordered polygon vertices.
    Returns: Space-separated coordinate pairs.
    Warning: The caller must supply a valid polygon outline.
    """
    return " ".join(
        f"{horizontal_float},{vertical_float}"
        for horizontal_float, vertical_float in polygon_tuple
    )


def create_icon_svg() -> str:
    """Create an editable SVG with the matching glider geometry.

    Args: None.
    Returns: Complete SVG markup.
    Warning: Keep its gradient aligned with the raster renderer.
    """
    polygons_str = "\n".join(
        f'    <polygon points="{format_polygon_points(polygon_tuple)}"/>'
        for polygon_tuple in GLIDER_POLYGONS_TUPLE
    )
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" '
        'viewBox="0 0 1024 1024" role="img" aria-labelledby="title">\n'
        '  <title id="title">Soartrace soaring glider with a fading '
        'flight trail</title>\n'
        '  <defs><linearGradient id="trail-fade" '
        'gradientUnits="userSpaceOnUse" x1="150" y1="836" '
        'x2="482" y2="562">\n'
        f'    <stop offset="0" stop-color="{MARK_COLOR_STR}" '
        'stop-opacity="0"/>\n'
        f'    <stop offset="1" stop-color="{MARK_COLOR_STR}" '
        'stop-opacity=".72"/>\n'
        '  </linearGradient></defs>\n'
        f'  <rect width="1024" height="1024" fill="{BACKGROUND_COLOR_STR}"/>\n'
        '  <path d="M150 836 C306 850 344 669 482 562" '
        'fill="none" stroke="url(#trail-fade)" stroke-width="22" '
        'stroke-linecap="round"/>\n'
        f'  <g fill="{MARK_COLOR_STR}" '
        'transform="translate(560 400) rotate(27)">\n'
        f'{polygons_str}\n'
        '  </g>\n'
        '</svg>\n'
    )
