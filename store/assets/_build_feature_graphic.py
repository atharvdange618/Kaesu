from PIL import Image, ImageDraw, ImageFont

BG = (41, 68, 49)        # #294431
FG = (240, 245, 233)     # #f0f5e9
DIM = (190, 201, 187)    # FG blended 75% toward BG

W, H = 1024, 500
MARK = 160
GAP = 16
LINE_GAP = 40

canvas = Image.new("RGB", (W, H), BG)
draw = ImageDraw.Draw(canvas)

# Ink box of the K inside the source icon, so the mark box's padding never
# offsets the lockup. Only off-white and gold count as ink.
icon = Image.open("assets/images/icon.png").convert("RGBA")
ip = icon.load()
ixs, iys = [], []
for y in range(1024):
    for x in range(1024):
        r, g, b, a = ip[x, y]
        if a > 128 and r > 150 and g > 150:
            ixs.append(x)
            iys.append(y)
scale = MARK / 1024
mk_x0, mk_y0 = min(ixs) * scale, min(iys) * scale
mk_x1, mk_y1 = max(ixs) * scale, max(iys) * scale
mk_ink_w, mk_ink_h = mk_x1 - mk_x0, mk_y1 - mk_y0

mark = icon.resize((MARK, MARK), Image.LANCZOS)

word_font = ImageFont.truetype("C:/Windows/Fonts/georgiab.ttf", 104)
tag_font = ImageFont.truetype("C:/Windows/Fonts/georgia.ttf", 34)
word, tag = "Kaesu", "Who owes whom, always current."

wb = draw.textbbox((0, 0), word, font=word_font)
tb = draw.textbbox((0, 0), tag, font=tag_font)
ww, wh = wb[2] - wb[0], wb[3] - wb[1]
tw, th = tb[2] - tb[0], tb[3] - tb[1]

lockup_w = mk_ink_w + GAP + ww
lockup_h = max(mk_ink_h, wh)
block_h = lockup_h + LINE_GAP + th

left = (W - lockup_w) / 2
top = (H - block_h) / 2

# Mark: shift so its ink, not its box, starts at the lockup edge.
canvas.paste(mark, (round(left - mk_x0), round(top + (lockup_h - mk_ink_h) / 2 - mk_y0)), mark)

# Wordmark: shift by the glyph's left/top bearing so its ink follows the mark.
draw.text(
    (left + mk_ink_w + GAP - wb[0], top + (lockup_h - wh) / 2 - wb[1]),
    word,
    font=word_font,
    fill=FG,
)

# Tagline: centred on its own ink.
draw.text(((W - tw) / 2 - tb[0], top + lockup_h + LINE_GAP - tb[1]), tag, font=tag_font, fill=DIM)

canvas.save("store/assets/feature-graphic.png", "PNG")
print("written:", Image.open("store/assets/feature-graphic.png").size)
