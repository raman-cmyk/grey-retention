"""C2 pixels only. Proposals initialize a graph cut; they never certify its result."""
import base64
import json
import sys
import cv2 as cv
import numpy as np

MAX_PIXELS = 8_000_000
payload = sys.stdin.buffer.read(24_000_001)
if len(payload) > 24_000_000:
    raise ValueError('clone_cv_input_limit')
data = json.loads(payload)
image = cv.imdecode(np.frombuffer(base64.b64decode(data['source'], validate=True), np.uint8), cv.IMREAD_COLOR)
if image is None or image.shape[0] * image.shape[1] > MAX_PIXELS:
    raise ValueError('clone_cv_source_limit')
h, w = image.shape[:2]
objects = data['proposal']['objects']
if not 1 <= len(objects) <= 30:
    raise ValueError('clone_cv_object_limit')
cv.setNumThreads(1)
exclude = cv.imdecode(np.frombuffer(base64.b64decode(data['exclude'], validate=True), np.uint8), cv.IMREAD_GRAYSCALE)
if exclude is None or exclude.shape != (h, w):
    raise ValueError('clone_cv_exclusion_limit')
if data.get('partition'):
    masks=[]
    for obj in objects:
        y,x,b,r=obj['box_2d'];left,top,right,bottom=round(x*w/1000),round(y*h/1000),round(r*w/1000),round(b*h/1000)
        crop=cv.imdecode(np.frombuffer(base64.b64decode(obj['mask'],validate=True),np.uint8),cv.IMREAD_GRAYSCALE)
        mask=np.zeros((h,w),np.uint8);mask[top:bottom,left:right]=(crop>=128).astype(np.uint8);masks.append(mask)
    total=sum(masks);markers=np.where(total==0,1,0).astype(np.int32)
    for i,mask in enumerate(masks):markers[(total==1)&(mask>0)]=i+2
    if np.any(total>1):cv.watershed(image,markers)
    output=[]
    for i,obj in enumerate(objects):
        result=np.where((markers==i+2)&(masks[i]>0),255,0).astype(np.uint8);ys,xs=np.nonzero(result)
        if not len(xs):raise ValueError('clone_cv_partition_empty')
        yy,xx,bb,rr=int(ys.min()),int(xs.min()),int(ys.max()+1),int(xs.max()+1)
        output.append({**obj,'box_2d':[yy/h*1000,xx/w*1000,bb/h*1000,rr/w*1000],'mask':base64.b64encode(cv.imencode('.png',result[yy:bb,xx:rr])[1]).decode('ascii')})
    print(json.dumps({'objects':output,'unresolved':data['proposal'].get('unresolved',[])}));sys.exit(0)
contours, _ = cv.findContours(exclude, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE)
for contour in contours:
    if cv.contourArea(contour) > 100:
        cv.fillConvexPoly(exclude, cv.convexHull(contour), 255)
polygons = []
extents = []
for obj in objects:
    y, x, b, r = obj['box_2d']
    if isinstance(obj['mask'], list):
        v = np.array(obj['mask'], np.float64)
        if len(v) < 3 or len(v) > 500 or v.shape[1] != 2 or not np.isfinite(v).all():
            raise ValueError('clone_cv_polygon_limit')
        def overlap(points):
            lo = points.min(axis=0); hi=points.max(axis=0)
            intersection=max(0,min(r,hi[0])-max(x,lo[0]))*max(0,min(b,hi[1])-max(y,lo[1]))
            return intersection/max(1,(r-x)*(b-y)+(hi[0]-lo[0])*(hi[1]-lo[1])-intersection)
        normal, swapped = overlap(v), overlap(v[:,::-1])
        if max(normal,swapped)<.2:
            raise ValueError('clone_cv_polygon_outside_extent')
        if swapped > normal: v=v[:,::-1]
        lo=v.min(axis=0); hi=v.max(axis=0)
        x,y,r,b=min(x,float(lo[0])),min(y,float(lo[1])),max(r,float(hi[0])),max(b,float(hi[1]))
        points = np.round(v * np.array([w, h]) / 1000).astype(np.int32)
        poly = np.zeros((h, w), np.uint8)
        cv.fillPoly(poly, [points], 1)
    else:
        encoded = obj['mask'].removeprefix('data:image/png;base64,')
        candidate = cv.imdecode(np.frombuffer(base64.b64decode(encoded, validate=True), np.uint8), cv.IMREAD_GRAYSCALE)
        if candidate is None or candidate.size > MAX_PIXELS:
            raise ValueError('clone_cv_mask_limit')
        left, top, right, bottom = int(x*w/1000), int(y*h/1000), int(np.ceil(r*w/1000)), int(np.ceil(b*h/1000))
        poly = np.zeros((h, w), np.uint8)
        poly[top:bottom,left:right] = (cv.resize(candidate,(right-left,bottom-top)) >= 128).astype(np.uint8)
    polygons.append(poly)
    extents.append((y,x,b,r))
output = []
for i, obj in enumerate(objects):
    poly = polygons[i]
    y, x, b, r = extents[i]
    left, right = max(0, int(x*w/1000)-24), min(w, int(np.ceil(r*w/1000))+24)
    top, bottom = max(0, int(y*h/1000)-24), min(h, int(np.ceil(b*h/1000))+24)
    roi=image[top:bottom,left:right]
    border=np.concatenate((roi[0],roi[-1],roi[:,0],roi[:,-1]))
    background=np.median(border,axis=0)
    contrast=np.max(np.abs(image.astype(np.float32)-background),axis=2)
    mask = np.zeros((h, w), np.uint8)
    mask[top:bottom,left:right] = cv.GC_PR_BGD
    mask[poly > 0] = cv.GC_PR_FGD
    distance = cv.distanceTransform(poly, cv.DIST_L2, 5)
    if data.get('cvMode',0)==0:
        mask[distance>max(3,float(distance.max())*.7)] = cv.GC_FGD
    elif data.get('cvMode',0)==1:
        mask[(distance>3)&(contrast>12)] = cv.GC_FGD
    else:
        expanded=cv.dilate(poly,np.ones((33,33),np.uint8))
        mask[(expanded>0)&(contrast>(25 if data.get('cvMode',0)==2 else 8))]=cv.GC_FGD
    for j, other in enumerate(polygons):
        if j != i:
            distance = cv.distanceTransform(other, cv.DIST_L2, 5)
            mask[distance > max(3, float(distance.max())*.5)] = cv.GC_BGD
    # Exterior background is measured from ROI-border pixels. Uniform white page
    # pixels must not become package foreground merely because a coarse polygon covers them.
    roi=image[top:bottom,left:right]
    border=np.concatenate((roi[0],roi[-1],roi[:,0],roi[:,-1]))
    background=np.median(border,axis=0)
    near=(np.max(np.abs(roi.astype(np.float32)-background),axis=2)<=(10 if data.get('cvMode',0)==0 else 3)).astype(np.uint8)
    n, labels=cv.connectedComponents(near)
    exterior=set(np.unique(np.concatenate((labels[0],labels[-1],labels[:,0],labels[:,-1]))).tolist())-{0}
    outside=np.isin(labels,list(exterior))
    mask[top:bottom,left:right][outside]=cv.GC_BGD
    mask[exclude > 128] = cv.GC_BGD
    cv.setRNGSeed(1)
    cv.grabCut(image, mask, None, np.zeros((1,65)), np.zeros((1,65)), 5, cv.GC_INIT_WITH_MASK)
    result = np.where((mask == cv.GC_FGD) | (mask == cv.GC_PR_FGD), 255, 0).astype(np.uint8)
    count, components, stats, _ = cv.connectedComponentsWithStats(result)
    minimum = max(32, int(result.sum()/255*.005))
    for k in range(1, count):
        if stats[k, cv.CC_STAT_AREA] < minimum or np.count_nonzero((components==k)&(poly>0)) < min(8,stats[k,cv.CC_STAT_AREA]*.15):
            result[components == k] = 0
    # Printed labels can contain background-coloured pixels; interior holes do not remove the physical package.
    contours,_=cv.findContours(result,cv.RETR_EXTERNAL,cv.CHAIN_APPROX_SIMPLE)
    cv.drawContours(result,contours,-1,255,cv.FILLED)
    result[exclude>128]=0
    ys, xs = np.nonzero(result)
    if len(xs) < 32:
        raise ValueError('clone_cv_no_subject_pixels')
    yy, xx, bb, rr = int(ys.min()), int(xs.min()), int(ys.max()+1), int(xs.max()+1)
    crop = result[yy:bb, xx:rr]
    output.append({**obj, 'box_2d':[yy/h*1000,xx/w*1000,bb/h*1000,rr/w*1000], 'mask':base64.b64encode(cv.imencode('.png',crop)[1]).decode('ascii')})
print(json.dumps({'objects':output, 'unresolved':data['proposal'].get('unresolved',[])}))
