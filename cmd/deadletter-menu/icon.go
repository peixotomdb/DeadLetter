package main

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
)

const (
	barSize     = 44
	barScale    = 4
	barCanvas   = barSize * barScale
	menuSize    = 32
	menuScale   = 4
	menuCanvas  = menuSize * menuScale
)

var (
	iconOnline  = buildBarIcon(stateOnline)
	iconUnread  = buildBarIcon(stateUnread)
	iconOffline = buildBarIcon(stateOffline)

	colorRunning = color.NRGBA{R: 48, G: 209, B: 88, A: 255}
	colorIdle    = color.NRGBA{R: 255, G: 159, B: 10, A: 255}
	colorDown    = color.NRGBA{R: 255, G: 69, B: 58, A: 255}
	colorBlue    = color.NRGBA{R: 10, G: 132, B: 255, A: 255}
	colorPurple  = color.NRGBA{R: 191, G: 90, B: 242, A: 255}
	colorRed     = color.NRGBA{R: 255, G: 55, B: 95, A: 255}
	colorTeal    = color.NRGBA{R: 100, G: 210, B: 255, A: 255}
	colorGreen   = color.NRGBA{R: 48, G: 209, B: 88, A: 255}
	colorGray    = color.NRGBA{R: 142, G: 142, B: 147, A: 255}
	colorOrange  = color.NRGBA{R: 255, G: 149, B: 0, A: 255}
	colorIndigo  = color.NRGBA{R: 94, G: 92, B: 230, A: 255}
	white        = color.NRGBA{R: 255, G: 255, B: 255, A: 255}

	statusIconRunning = bulletIcon(colorRunning)
	statusIconIdle    = bulletIcon(colorIdle)
	statusIconDown    = bulletIcon(colorDown)

	sectionInbox    = sectionIcon(colorBlue, glyphEnvelope)
	sectionKafka    = sectionIcon(colorPurple, glyphKafka)
	sectionRedis    = sectionIcon(colorRed, glyphRedis)
	sectionWebhooks = sectionIcon(colorTeal, glyphChevrons)
	sectionSend     = sectionIcon(colorGreen, glyphArrow)
	sectionSMTP     = sectionIcon(colorGray, glyphClipboard)
	sectionHTTP     = sectionIcon(colorGray, glyphClipboard)
	sectionLogs     = sectionIcon(colorOrange, glyphLines)
	sectionRestart  = sectionIcon(colorIndigo, glyphRefresh)
	sectionRecent   = sectionIcon(colorGray, glyphClock)
	sectionQuit     = sectionIcon(colorGray, glyphX)
)

type iconState int

const (
	stateOnline iconState = iota
	stateUnread
	stateOffline
)

// menu bar (status area) icon — template, monochrome envelope.

func buildBarIcon(state iconState) []byte {
	big := image.NewNRGBA(image.Rect(0, 0, barCanvas, barCanvas))
	ink := color.NRGBA{A: 255}
	dim := color.NRGBA{A: 150}
	clear := color.NRGBA{}

	body := ink
	if state == stateOffline {
		body = dim
	}

	padX := 3 * barScale
	padY := 9 * barScale
	x0, y0 := padX, padY
	x1, y1 := barCanvas-padX, barCanvas-padY
	radius := 4 * barScale

	fillRoundedRect(big, x0, y0, x1, y1, radius, body)

	midX := (x0 + x1) / 2
	midY := y0 + (y1-y0)*55/100
	cutThick := 3 * barScale
	inset := 1 * barScale
	drawThickLine(big, x0+inset, y0+inset, midX, midY, cutThick, clear)
	drawThickLine(big, x1-inset, y0+inset, midX, midY, cutThick, clear)

	if state == stateUnread {
		cx, cy := barCanvas-6*barScale, 6*barScale
		r := 5 * barScale
		drawFilledCircle(big, cx, cy, r+barScale, clear)
		drawFilledCircle(big, cx, cy, r, ink)
	}
	if state == stateOffline {
		cx, cy := barCanvas-6*barScale, barCanvas-6*barScale
		r := 5 * barScale
		drawFilledCircle(big, cx, cy, r+barScale, clear)
		drawFilledCircle(big, cx, cy, r, ink)
	}

	return encodePNG(downsample(big, barScale))
}

// status bullet — filled colored circle on transparent.

func bulletIcon(c color.NRGBA) []byte {
	big := image.NewNRGBA(image.Rect(0, 0, menuCanvas, menuCanvas))
	cx, cy := menuCanvas/2, menuCanvas/2
	drawFilledCircle(big, cx, cy, menuCanvas/2-menuCanvas/10, c)
	return encodePNG(downsample(big, menuScale))
}

// section icon — colored squircle with white glyph.

func sectionIcon(bg color.NRGBA, glyph func(img *image.NRGBA, s int)) []byte {
	big := image.NewNRGBA(image.Rect(0, 0, menuCanvas, menuCanvas))
	fillRoundedRect(big, 0, 0, menuCanvas-1, menuCanvas-1, menuCanvas/5, bg)
	glyph(big, menuCanvas)
	return encodePNG(downsample(big, menuScale))
}

// glyphs — all drawn in white on provided canvas.

func glyphEnvelope(img *image.NRGBA, s int) {
	w := s * 6 / 10
	h := s * 4 / 10
	x0 := (s - w) / 2
	y0 := (s - h) / 2
	x1, y1 := x0+w, y0+h
	thick := s / 22
	strokeRoundedRect(img, x0, y0, x1, y1, s/18, thick, white)
	mid := (x0 + x1) / 2
	midY := y0 + h*4/10
	drawThickLine(img, x0+thick, y0+thick, mid, midY, thick, white)
	drawThickLine(img, x1-thick, y0+thick, mid, midY, thick, white)
}

func glyphKafka(img *image.NRGBA, s int) {
	// stylized K: vertical bar + two diagonals
	thick := s / 10
	x0 := s * 7 / 20
	y0 := s * 6 / 20
	y1 := s * 14 / 20
	yMid := (y0 + y1) / 2
	x1 := s * 13 / 20
	drawThickLine(img, x0, y0, x0, y1, thick, white)
	drawThickLine(img, x0, yMid, x1, y0, thick, white)
	drawThickLine(img, x0, yMid, x1, y1, thick, white)
}

func glyphRedis(img *image.NRGBA, s int) {
	// database — 3 stacked pill bars
	w := s * 6 / 10
	x0 := (s - w) / 2
	x1 := x0 + w
	h := s / 11
	gap := s / 18
	yMid := s / 2
	for i := -1; i <= 1; i++ {
		y := yMid + i*(h+gap) - h/2
		fillRoundedRect(img, x0, y, x1, y+h, h/2, white)
	}
}

func glyphChevrons(img *image.NRGBA, s int) {
	// >> double chevron
	thick := s / 11
	y0 := s * 6 / 20
	y1 := s * 14 / 20
	yMid := s / 2
	x0 := s * 6 / 20
	xMid := s * 10 / 20
	x1 := s * 14 / 20
	drawThickLine(img, x0, y0, xMid, yMid, thick, white)
	drawThickLine(img, xMid, yMid, x0, y1, thick, white)
	drawThickLine(img, xMid, y0, x1, yMid, thick, white)
	drawThickLine(img, x1, yMid, xMid, y1, thick, white)
}

func glyphArrow(img *image.NRGBA, s int) {
	// right-pointing triangle (paper plane feel)
	thick := s / 14
	x0 := s * 7 / 20
	x1 := s * 14 / 20
	y0 := s * 6 / 20
	y1 := s * 14 / 20
	yMid := s / 2
	drawThickLine(img, x0, y0, x1, yMid, thick, white)
	drawThickLine(img, x1, yMid, x0, y1, thick, white)
	drawThickLine(img, x0, y0, x0, y1, thick, white)
}

func glyphClipboard(img *image.NRGBA, s int) {
	thick := s / 18
	// sheet
	x0 := s * 6 / 20
	x1 := s * 14 / 20
	y0 := s * 6 / 20
	y1 := s * 15 / 20
	strokeRoundedRect(img, x0, y0, x1, y1, s/20, thick, white)
	// clip
	cx0 := s * 9 / 20
	cx1 := s * 11 / 20
	cy0 := s * 4 / 20
	cy1 := s * 7 / 20
	fillRoundedRect(img, cx0, cy0, cx1, cy1, s/30, white)
}

func glyphLines(img *image.NRGBA, s int) {
	// 4 short horizontal lines (log)
	w := s * 6 / 10
	x0 := (s - w) / 2
	x1 := x0 + w
	h := s / 26
	gap := s / 14
	yStart := s*8/20 - h
	for i := 0; i < 4; i++ {
		y := yStart + i*(h+gap)
		length := w
		if i%2 == 1 {
			length = w * 7 / 10
		}
		fillRoundedRect(img, x0, y, x0+length, y+h, h/2, white)
		_ = x1
	}
}

func glyphRefresh(img *image.NRGBA, s int) {
	// 3/4 circle arc + arrow tip
	cx, cy := s/2, s/2
	rOut := s * 7 / 20
	rIn := s * 5 / 20
	for y := -rOut; y <= rOut; y++ {
		for x := -rOut; x <= rOut; x++ {
			dist2 := x*x + y*y
			if dist2 > rOut*rOut || dist2 < rIn*rIn {
				continue
			}
			// omit top-right quadrant (positive x, negative y)
			if x > 0 && y < -rIn/2 {
				continue
			}
			img.Set(cx+x, cy+y, white)
		}
	}
	// arrow tip at top, pointing right
	tipX := cx + s/25
	tipY := cy - rOut
	size := s / 10
	fillTriangle(img, tipX, tipY-size/2, tipX+size, tipY, tipX, tipY+size/2, white)
}

func glyphClock(img *image.NRGBA, s int) {
	thick := s / 20
	cx, cy := s/2, s/2
	r := s * 6 / 20
	strokeCircle(img, cx, cy, r, thick, white)
	// hands
	drawThickLine(img, cx, cy, cx, cy-r*7/10, thick, white)
	drawThickLine(img, cx, cy, cx+r*5/10, cy, thick, white)
}

func glyphX(img *image.NRGBA, s int) {
	thick := s / 12
	p := s * 6 / 20
	drawThickLine(img, p, p, s-p, s-p, thick, white)
	drawThickLine(img, s-p, p, p, s-p, thick, white)
}

// primitives.

func strokeRoundedRect(img *image.NRGBA, x0, y0, x1, y1, r, thick int, c color.NRGBA) {
	inX0, inY0 := x0+thick, y0+thick
	inX1, inY1 := x1-thick, y1-thick
	inR := r - thick
	if inR < 0 {
		inR = 0
	}
	for y := y0; y <= y1; y++ {
		for x := x0; x <= x1; x++ {
			if insideRR(x, y, x0, y0, x1, y1, r) && !insideRR(x, y, inX0, inY0, inX1, inY1, inR) {
				img.Set(x, y, c)
			}
		}
	}
}

func fillRoundedRect(img *image.NRGBA, x0, y0, x1, y1, r int, c color.NRGBA) {
	for y := y0; y <= y1; y++ {
		for x := x0; x <= x1; x++ {
			if insideRR(x, y, x0, y0, x1, y1, r) {
				img.Set(x, y, c)
			}
		}
	}
}

func insideRR(x, y, x0, y0, x1, y1, r int) bool {
	if x < x0 || x > x1 || y < y0 || y > y1 {
		return false
	}
	dx, dy := 0, 0
	switch {
	case x-x0 < r:
		dx = r - (x - x0)
	case x1-x < r:
		dx = r - (x1 - x)
	}
	switch {
	case y-y0 < r:
		dy = r - (y - y0)
	case y1-y < r:
		dy = r - (y1 - y)
	}
	if dx > 0 && dy > 0 {
		return dx*dx+dy*dy <= r*r
	}
	return true
}

func drawThickLine(img *image.NRGBA, x0, y0, x1, y1, thick int, c color.NRGBA) {
	dx := x1 - x0
	dy := y1 - y0
	steps := absInt(dx)
	if absInt(dy) > steps {
		steps = absInt(dy)
	}
	if steps == 0 {
		return
	}
	r := thick / 2
	for i := 0; i <= steps; i++ {
		x := x0 + i*dx/steps
		y := y0 + i*dy/steps
		drawFilledCircle(img, x, y, r, c)
	}
}

func drawFilledCircle(img *image.NRGBA, cx, cy, r int, c color.NRGBA) {
	for y := -r; y <= r; y++ {
		for x := -r; x <= r; x++ {
			if x*x+y*y <= r*r {
				img.Set(cx+x, cy+y, c)
			}
		}
	}
}

func strokeCircle(img *image.NRGBA, cx, cy, r, thick int, c color.NRGBA) {
	rOut := r + thick/2
	rIn := r - thick/2
	for y := -rOut; y <= rOut; y++ {
		for x := -rOut; x <= rOut; x++ {
			d := x*x + y*y
			if d <= rOut*rOut && d >= rIn*rIn {
				img.Set(cx+x, cy+y, c)
			}
		}
	}
}

func fillTriangle(img *image.NRGBA, x0, y0, x1, y1, x2, y2 int, c color.NRGBA) {
	minX := minInt(x0, minInt(x1, x2))
	maxX := maxInt(x0, maxInt(x1, x2))
	minY := minInt(y0, minInt(y1, y2))
	maxY := maxInt(y0, maxInt(y1, y2))
	for y := minY; y <= maxY; y++ {
		for x := minX; x <= maxX; x++ {
			if pointInTri(x, y, x0, y0, x1, y1, x2, y2) {
				img.Set(x, y, c)
			}
		}
	}
}

func pointInTri(px, py, x0, y0, x1, y1, x2, y2 int) bool {
	s1 := edgeSign(px, py, x0, y0, x1, y1)
	s2 := edgeSign(px, py, x1, y1, x2, y2)
	s3 := edgeSign(px, py, x2, y2, x0, y0)
	hasNeg := s1 < 0 || s2 < 0 || s3 < 0
	hasPos := s1 > 0 || s2 > 0 || s3 > 0
	return !(hasNeg && hasPos)
}

func edgeSign(px, py, ax, ay, bx, by int) int {
	return (px-bx)*(ay-by) - (ax-bx)*(py-by)
}

func downsample(src *image.NRGBA, factor int) *image.NRGBA {
	b := src.Bounds()
	outW := b.Dx() / factor
	outH := b.Dy() / factor
	dst := image.NewNRGBA(image.Rect(0, 0, outW, outH))
	n := uint32(factor * factor)
	for y := 0; y < outH; y++ {
		for x := 0; x < outW; x++ {
			var rS, gS, bS, aS uint32
			for sy := 0; sy < factor; sy++ {
				for sx := 0; sx < factor; sx++ {
					p := src.NRGBAAt(x*factor+sx, y*factor+sy)
					a := uint32(p.A)
					rS += uint32(p.R) * a
					gS += uint32(p.G) * a
					bS += uint32(p.B) * a
					aS += a
				}
			}
			if aS == 0 {
				dst.SetNRGBA(x, y, color.NRGBA{})
				continue
			}
			dst.SetNRGBA(x, y, color.NRGBA{
				R: uint8(rS / aS),
				G: uint8(gS / aS),
				B: uint8(bS / aS),
				A: uint8(aS / n),
			})
		}
	}
	return dst
}

func encodePNG(img *image.NRGBA) []byte {
	var buf bytes.Buffer
	_ = png.Encode(&buf, img)
	return buf.Bytes()
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

func maxInt(a, b int) int {
	if a > b {
		return a
	}
	return b
}
