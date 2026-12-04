# The blind test's control: OpenCV's "oil painting" filter (cv2.xphoto.oilPainting, from
# opencv-contrib-python) on the same 1024x768 photo crops the engine paints from.
#
#   python scripts/blind-test/filter.py <photo-dir> <out-dir>
#
# Parameters are fixed by docs/blind-test/PREREGISTRATION.md: size 7, dynRatio 1.
import os
import sys

import cv2

SIZE = 7
DYN_RATIO = 1

src, out = sys.argv[1], sys.argv[2]
os.makedirs(out, exist_ok=True)
for name in sorted(os.listdir(src)):
    if not name.endswith(".jpg"):
        continue
    img = cv2.imread(os.path.join(src, name))
    cv2.imwrite(os.path.join(out, name.replace(".jpg", ".png")), cv2.xphoto.oilPainting(img, SIZE, DYN_RATIO))
    print(name)
