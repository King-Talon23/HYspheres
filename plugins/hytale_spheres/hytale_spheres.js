(function () {
  'use strict';

  const PLUGIN_ID = 'hytale_spheres';
  const SUPPORTED_HYTALE_FORMATS = ['hytale_character', 'hytale_prop'];
  const SUN_DIRECTION = normalizeVector([0.42, 0.72, 0.55]);
  const registeredActions = [];

  function normalizeVector(vector) {
    const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
    return [vector[0] / length, vector[1] / length, vector[2] / length];
  }

  function dotProduct(first, second) {
    return first[0] * second[0] + first[1] * second[1] + first[2] * second[2];
  }

  function crossProduct(first, second) {
    return [
      first[1] * second[2] - first[2] * second[1],
      first[2] * second[0] - first[0] * second[2],
      first[0] * second[1] - first[1] * second[0]
    ];
  }

  function basisToQuaternion(rightAxis, upAxis, forwardAxis) {
    const m00 = rightAxis[0], m01 = upAxis[0], m02 = forwardAxis[0];
    const m10 = rightAxis[1], m11 = upAxis[1], m12 = forwardAxis[1];
    const m20 = rightAxis[2], m21 = upAxis[2], m22 = forwardAxis[2];
    const diagonalSum = m00 + m11 + m22;

    let qx, qy, qz, qw, scale;
    if (diagonalSum > 0) {
      scale = Math.sqrt(diagonalSum + 1) * 2;
      qw = 0.25 * scale;
      qx = (m21 - m12) / scale;
      qy = (m02 - m20) / scale;
      qz = (m10 - m01) / scale;
    } else if (m00 > m11 && m00 > m22) {
      scale = Math.sqrt(1 + m00 - m11 - m22) * 2;
      qw = (m21 - m12) / scale;
      qx = 0.25 * scale;
      qy = (m01 + m10) / scale;
      qz = (m02 + m20) / scale;
    } else if (m11 > m22) {
      scale = Math.sqrt(1 + m11 - m00 - m22) * 2;
      qw = (m02 - m20) / scale;
      qx = (m01 + m10) / scale;
      qy = 0.25 * scale;
      qz = (m12 + m21) / scale;
    } else {
      scale = Math.sqrt(1 + m22 - m00 - m11) * 2;
      qw = (m10 - m01) / scale;
      qx = (m02 + m20) / scale;
      qy = (m12 + m21) / scale;
      qz = 0.25 * scale;
    }

    const length = Math.hypot(qx, qy, qz, qw) || 1;
    return {
      x: +(qx / length).toFixed(6),
      y: +(qy / length).toFixed(6),
      z: +(qz / length).toFixed(6),
      w: +(qw / length).toFixed(6)
    };
  }

  function quaternionToBlockbenchDegrees(quaternion) {
    const threeQuat = new THREE.Quaternion(quaternion.x, quaternion.y, quaternion.z, quaternion.w).normalize();
    const eulerAngles = new THREE.Euler().setFromQuaternion(threeQuat, 'ZYX');
    const radiansToDegrees = 180 / Math.PI;
    return [
      +(eulerAngles.x * radiansToDegrees).toFixed(3),
      +(eulerAngles.y * radiansToDegrees).toFixed(3),
      +(eulerAngles.z * radiansToDegrees).toFixed(3)
    ];
  }

  function buildIcosphereDirections(subdivisionLevel) {
    const goldenRatio = (1 + Math.sqrt(5)) / 2;
    const baseCorners = [
      [-1, goldenRatio, 0], [1, goldenRatio, 0], [-1, -goldenRatio, 0], [1, -goldenRatio, 0],
      [0, -1, goldenRatio], [0, 1, goldenRatio], [0, -1, -goldenRatio], [0, 1, -goldenRatio],
      [goldenRatio, 0, -1], [goldenRatio, 0, 1], [-goldenRatio, 0, -1], [-goldenRatio, 0, 1]
    ].map(normalizeVector);

    const baseTriangles = [
      [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
      [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
      [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
      [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]
    ];

    const seenKeys = new Set();
    const sphereDirections = [];

    for (const [indexA, indexB, indexC] of baseTriangles) {
      const cornerA = baseCorners[indexA];
      const cornerB = baseCorners[indexB];
      const cornerC = baseCorners[indexC];

      for (let stepA = 0; stepA <= subdivisionLevel; stepA++) {
        for (let stepB = 0; stepB <= subdivisionLevel - stepA; stepB++) {
          const stepC = subdivisionLevel - stepA - stepB;
          const direction = normalizeVector([
            stepA * cornerA[0] + stepB * cornerB[0] + stepC * cornerC[0],
            stepA * cornerA[1] + stepB * cornerB[1] + stepC * cornerC[1],
            stepA * cornerA[2] + stepB * cornerB[2] + stepC * cornerC[2]
          ]);
          const uniqueKey = `${Math.round(direction[0] * 1e5)},${Math.round(direction[1] * 1e5)},${Math.round(direction[2] * 1e5)}`;
          if (!seenKeys.has(uniqueKey)) {
            seenKeys.add(uniqueKey);
            sphereDirections.push(direction);
          }
        }
      }
    }

    return sphereDirections;
  }

  function createCubeFaceColorSampler(selectedCube) {
    const cachedTextures = new Map();

    function readTexturePixels(textureId) {
      if (cachedTextures.has(textureId)) {
        return cachedTextures.get(textureId);
      }

      const texture = Texture.all.find(item => item.uuid === textureId) || Texture.selected || Texture.all[0];
      const imageSource = texture && (texture.canvas || texture.img);
      if (!texture || !imageSource) {
        cachedTextures.set(textureId, null);
        return null;
      }

      const pixelWidth = imageSource.naturalWidth || imageSource.width || texture.width || 64;
      const pixelHeight = imageSource.naturalHeight || imageSource.height || texture.height || 64;
      const offscreenCanvas = document.createElement('canvas');
      offscreenCanvas.width = pixelWidth;
      offscreenCanvas.height = pixelHeight;
      const context = offscreenCanvas.getContext('2d');
      context.drawImage(imageSource, 0, 0, pixelWidth, pixelHeight);

      const textureInfo = {
        pixels: context.getImageData(0, 0, pixelWidth, pixelHeight).data,
        pixelWidth,
        pixelHeight,
        uvWidth: texture.uv_width || Project.texture_width || pixelWidth,
        uvHeight: texture.uv_height || Project.texture_height || pixelHeight
      };
      cachedTextures.set(textureId, textureInfo);
      return textureInfo;
    }

    const cubeFaces = {};
    for (const sideName of ['north', 'south', 'east', 'west', 'up', 'down']) {
      const face = selectedCube.faces[sideName];
      if (face && face.texture !== null && face.texture !== false) {
        cubeFaces[sideName] = {
          uvBounds: face.uv.slice(),
          textureInfo: readTexturePixels(face.texture)
        };
      }
    }

    return function sampleColorFromCube(dirX, dirY, dirZ) {
      const absX = Math.abs(dirX);
      const absY = Math.abs(dirY);
      const absZ = Math.abs(dirZ);
      let sideName, faceU, faceV;

      if (absX >= absY && absX >= absZ) {
        sideName = dirX > 0 ? 'east' : 'west';
        faceU = dirX > 0 ? 0.5 - 0.5 * (dirZ / absX) : 0.5 + 0.5 * (dirZ / absX);
        faceV = 0.5 - 0.5 * (dirY / absX);
      } else if (absY >= absX && absY >= absZ) {
        sideName = dirY > 0 ? 'up' : 'down';
        faceU = 0.5 + 0.5 * (dirX / absY);
        faceV = dirY > 0 ? 0.5 + 0.5 * (dirZ / absY) : 0.5 - 0.5 * (dirZ / absY);
      } else {
        sideName = dirZ > 0 ? 'south' : 'north';
        faceU = dirZ > 0 ? 0.5 + 0.5 * (dirX / absZ) : 0.5 - 0.5 * (dirX / absZ);
        faceV = 0.5 - 0.5 * (dirY / absZ);
      }

      const faceEntry = cubeFaces[sideName];
      if (!faceEntry || !faceEntry.textureInfo) {
        return [210, 210, 215];
      }

      const [uvLeft, uvTop, uvRight, uvBottom] = faceEntry.uvBounds;
      const scaleX = faceEntry.textureInfo.pixelWidth / faceEntry.textureInfo.uvWidth;
      const scaleY = faceEntry.textureInfo.pixelHeight / faceEntry.textureInfo.uvHeight;
      const pixelX = Math.min(
        faceEntry.textureInfo.pixelWidth - 1,
        Math.max(0, Math.floor((uvLeft + faceU * (uvRight - uvLeft)) * scaleX))
      );
      const pixelY = Math.min(
        faceEntry.textureInfo.pixelHeight - 1,
        Math.max(0, Math.floor((uvTop + faceV * (uvBottom - uvTop)) * scaleY))
      );
      const pixelIndex = (pixelY * faceEntry.textureInfo.pixelWidth + pixelX) * 4;
      return [
        faceEntry.textureInfo.pixels[pixelIndex],
        faceEntry.textureInfo.pixels[pixelIndex + 1],
        faceEntry.textureInfo.pixels[pixelIndex + 2]
      ];
    };
  }

  function createEquirectangularColorSampler(imageData) {
    return function sampleColorFromImage(dirX, dirY, dirZ) {
      const horizontalCoord = 0.5 + Math.atan2(dirZ, dirX) / (2 * Math.PI);
      const verticalCoord = 0.5 - Math.asin(Math.max(-1, Math.min(1, dirY))) / Math.PI;
      const pixelX = Math.min(imageData.width - 1, Math.max(0, Math.floor(horizontalCoord * imageData.width)));
      const pixelY = Math.min(imageData.height - 1, Math.max(0, Math.floor(verticalCoord * imageData.height)));
      const pixelIndex = (pixelY * imageData.width + pixelX) * 4;
      return [
        imageData.data[pixelIndex],
        imageData.data[pixelIndex + 1],
        imageData.data[pixelIndex + 2]
      ];
    };
  }

  function sampleLayeredWaveNoise(x, y, z) {
    return (
      0.50 * Math.sin(x * 2.3 + y * 1.7 + z * 1.1) * Math.cos(y * 2.1 - z * 1.9) +
      0.28 * Math.sin(x * 4.7 - y * 3.9 + z * 4.3 + 1.2) +
      0.14 * Math.cos(x * 8.9 + y * 9.3 - z * 7.7 + 2.4) +
      0.08 * Math.sin(x * 16.3 - y * 15.1 - z * 17.9 + 0.7)
    );
  }

  function createPresetColorSampler(presetName) {
    if (presetName === 'solid') {
      return () => [222, 226, 232];
    }

    if (presetName === 'grid') {
      return (dirX, dirY, dirZ) => {
        const latitudeDeg = Math.asin(Math.max(-1, Math.min(1, dirY))) * 180 / Math.PI;
        const longitudeDeg = Math.atan2(dirZ, dirX) * 180 / Math.PI;
        const isGridLine =
          Math.abs(((latitudeDeg + 90) % 30) - 15) > 14.1 ||
          Math.abs(((longitudeDeg + 180) % 30) - 15) > 14.1;
        const baseShade = 215 + 18 * dirY;
        return isGridLine ? [115, 140, 175] : [baseShade, baseShade, Math.min(255, baseShade + 6)];
      };
    }

    if (presetName === 'lava') {
      return (dirX, dirY, dirZ) => {
        const wave =
          sampleLayeredWaveNoise(dirX * 2.2, dirY * 2.2, dirZ * 2.2) +
          0.35 * sampleLayeredWaveNoise(dirX * 5.5, dirY * 5.5, dirZ * 5.5);
        const lavaGlow = Math.max(0, 1 - Math.abs(wave) * 4.5);
        return [
          Math.min(255, 36 + lavaGlow * 219),
          Math.min(255, 28 + Math.pow(lavaGlow, 1.8) * 165),
          Math.min(255, 34 + Math.pow(lavaGlow, 3.5) * 60)
        ];
      };
    }

    return (dirX, dirY, dirZ) => {
      const continentHeight = sampleLayeredWaveNoise(dirX * 1.4 + 0.3, dirY * 1.4 - 0.2, dirZ * 1.4 + 0.5);
      const terrainDetail = sampleLayeredWaveNoise(dirX * 3.5 + 1.1, dirY * 3.5 + 0.4, dirZ * 3.5 - 0.8) * 0.25;
      const elevation = continentHeight + terrainDetail;
      const isPolarIce = Math.abs(dirY) > 0.82 + 0.06 * terrainDetail;
      const cloudAmount = Math.max(
        0,
        Math.min(0.88, (sampleLayeredWaveNoise(dirX * 2.6 - 1.7, dirY * 3.2 + 0.9, dirZ * 2.6 + 2.1) - 0.35) * 3.2)
      );

      let red, green, blue;
      if (isPolarIce) {
        red = 236; green = 244; blue = 252;
      } else if (elevation <= 0.015) {
        red = 24; green = 72; blue = 152;
      } else if (elevation <= 0.06) {
        red = 42; green = 138; blue = 196;
      } else if (elevation <= 0.30) {
        red = 64; green = 150; blue = 70;
      } else if (elevation <= 0.50) {
        red = 138; green = 150; blue = 82;
      } else {
        red = 174; green = 168; blue = 158;
      }

      return [
        red * (1 - cloudAmount) + 250 * cloudAmount,
        green * (1 - cloudAmount) + 252 * cloudAmount,
        blue * (1 - cloudAmount) + 255 * cloudAmount
      ];
    };
  }

  function applySmoothSphereLighting(color, sphereDirection) {
    const sunAlignment = Math.max(0, dotProduct(sphereDirection, SUN_DIRECTION));
    const skyLight = 0.5 + 0.5 * sphereDirection[1];
    const brightness = 0.56 + 0.14 * skyLight + 0.38 * sunAlignment;
    return [
      Math.min(255, Math.round(color[0] * brightness)),
      Math.min(255, Math.round(color[1] * brightness)),
      Math.min(255, Math.round(color[2] * brightness))
    ];
  }

  function clipFacePolygon(polygon, weightRight, weightUp, planeLimit) {
    const clippedPolygon = [];
    for (let edgeIndex = 0; edgeIndex < polygon.length; edgeIndex++) {
      const startPoint = polygon[edgeIndex];
      const endPoint = polygon[(edgeIndex + 1) % polygon.length];
      const startDist = weightRight * startPoint[0] + weightUp * startPoint[1] - planeLimit;
      const endDist = weightRight * endPoint[0] + weightUp * endPoint[1] - planeLimit;

      if (startDist <= 1e-9) {
        clippedPolygon.push(startPoint);
      }
      if ((startDist <= 1e-9) !== (endDist <= 1e-9)) {
        const fraction = startDist / (startDist - endDist);
        clippedPolygon.push([
          startPoint[0] + fraction * (endPoint[0] - startPoint[0]),
          startPoint[1] + fraction * (endPoint[1] - startPoint[1])
        ]);
      }
    }
    return clippedPolygon;
  }

  function findClosestDirections(allDirections, targetIndex, neighborCount) {
    const targetDirection = allDirections[targetIndex];
    const rankedNeighbors = [];

    for (let otherIndex = 0; otherIndex < allDirections.length; otherIndex++) {
      if (otherIndex !== targetIndex) {
        rankedNeighbors.push([dotProduct(targetDirection, allDirections[otherIndex]), otherIndex]);
      }
    }

    rankedNeighbors.sort((first, second) => second[0] - first[0]);
    return rankedNeighbors.slice(0, neighborCount).map(entry => allDirections[entry[1]]);
  }

  function buildGoldbergSphereAtlas(allDirections, faceIndices, sphereRadius, tilePixelSize, colorSampler) {
    const faceCount = faceIndices.length;
    const tilesPerRow = 16;
    const tileRows = Math.ceil(faceCount / tilesPerRow);
    const atlasWidth = tilesPerRow * tilePixelSize;
    const minimumAtlasHeight = tileRows * tilePixelSize;
    let atlasHeight = 1;
    while (atlasHeight < minimumAtlasHeight) {
      atlasHeight <<= 1;
    }

    const atlasCanvas = document.createElement('canvas');
    atlasCanvas.width = atlasWidth;
    atlasCanvas.height = atlasHeight;
    const atlasContext = atlasCanvas.getContext('2d');
    const atlasImage = atlasContext.createImageData(atlasWidth, atlasHeight);
    const atlasPixels = atlasImage.data;

    const surfaceShrink = allDirections.length <= 300 ? 0.991 : (allDirections.length <= 1600 ? 0.998 : 0.9993);
    const facePlaneDistance = sphereRadius * surfaceShrink;
    const transparentPaddingPixels = 2.0;
    const edgeOverlapPixels = allDirections.length <= 300 ? 0.35 : (allDirections.length <= 1600 ? 0.20 : 0.10);
    const bakedQuads = [];

    for (let localIndex = 0; localIndex < faceCount; localIndex++) {
      const directionIndex = faceIndices[localIndex];
      const surfaceNormal = allDirections[directionIndex];
      const neighborDirections = findClosestDirections(allDirections, directionIndex, 9);

      const referenceAxis = Math.abs(surfaceNormal[1]) < 0.95 ? [0, 1, 0] : [1, 0, 0];
      const rightAxis = normalizeVector(crossProduct(referenceAxis, surfaceNormal));
      const upAxis = normalizeVector(crossProduct(surfaceNormal, rightAxis));

      let facePolygon = [
        [-sphereRadius, -sphereRadius],
        [sphereRadius, -sphereRadius],
        [sphereRadius, sphereRadius],
        [-sphereRadius, sphereRadius]
      ];

      for (const neighbor of neighborDirections) {
        const weightRight = dotProduct(neighbor, rightAxis);
        const weightUp = dotProduct(neighbor, upAxis);
        const planeLimit = facePlaneDistance * (1 - dotProduct(neighbor, surfaceNormal));
        const clipped = clipFacePolygon(facePolygon, weightRight, weightUp, planeLimit);
        if (clipped.length < 3) {
          break;
        }
        facePolygon = clipped;
      }

      let minRight = Infinity, maxRight = -Infinity;
      let minUp = Infinity, maxUp = -Infinity;
      for (const [rightCoord, upCoord] of facePolygon) {
        if (rightCoord < minRight) minRight = rightCoord;
        if (rightCoord > maxRight) maxRight = rightCoord;
        if (upCoord < minUp) minUp = upCoord;
        if (upCoord > maxUp) maxUp = upCoord;
      }

      const paddingScale = tilePixelSize / (tilePixelSize - 2 * transparentPaddingPixels);
      const quadWorldWidth = (maxRight - minRight) * paddingScale;
      const quadWorldHeight = (maxUp - minUp) * paddingScale;
      const midRight = 0.5 * (minRight + maxRight);
      const midUp = 0.5 * (minUp + maxUp);

      const quadCenter = [
        facePlaneDistance * surfaceNormal[0] + midRight * rightAxis[0] + midUp * upAxis[0],
        facePlaneDistance * surfaceNormal[1] + midRight * rightAxis[1] + midUp * upAxis[1],
        facePlaneDistance * surfaceNormal[2] + midRight * rightAxis[2] + midUp * upAxis[2]
      ];

      const worldUnitsPerPixel = Math.max(quadWorldWidth, quadWorldHeight) / tilePixelSize;
      const borderPlanes = neighborDirections
        .map(neighbor => {
          const weightRight = dotProduct(neighbor, rightAxis);
          const weightUp = dotProduct(neighbor, upAxis);
          const edgeLength = Math.hypot(weightRight, weightUp);
          const planeLimit = facePlaneDistance * (1 - dotProduct(neighbor, surfaceNormal));
          return [weightRight, weightUp, edgeLength, planeLimit];
        })
        .filter(plane => plane[2] > 1e-9);

      const tileOriginX = (localIndex % tilesPerRow) * tilePixelSize;
      const tileOriginY = Math.floor(localIndex / tilesPerRow) * tilePixelSize;

      for (let pixelY = 0; pixelY < tilePixelSize; pixelY++) {
        const localUp = midUp - ((pixelY + 0.5) / tilePixelSize - 0.5) * quadWorldHeight;
        for (let pixelX = 0; pixelX < tilePixelSize; pixelX++) {
          const localRight = midRight + ((pixelX + 0.5) / tilePixelSize - 0.5) * quadWorldWidth;

          let isInsidePolygon = true;
          for (const [weightRight, weightUp, edgeLength, planeLimit] of borderPlanes) {
            const distanceOutside = (weightRight * localRight + weightUp * localUp - planeLimit) / edgeLength;
            if (distanceOutside > edgeOverlapPixels * worldUnitsPerPixel) {
              isInsidePolygon = false;
              break;
            }
          }
          if (!isInsidePolygon) {
            continue;
          }

          const pointDirection = normalizeVector([
            facePlaneDistance * surfaceNormal[0] + localRight * rightAxis[0] + localUp * upAxis[0],
            facePlaneDistance * surfaceNormal[1] + localRight * rightAxis[1] + localUp * upAxis[1],
            facePlaneDistance * surfaceNormal[2] + localRight * rightAxis[2] + localUp * upAxis[2]
          ]);

          const baseColor = colorSampler(pointDirection[0], pointDirection[1], pointDirection[2]);
          const shadedColor = applySmoothSphereLighting(baseColor, pointDirection);
          const atlasIndex = ((tileOriginY + pixelY) * atlasWidth + (tileOriginX + pixelX)) * 4;
          atlasPixels[atlasIndex] = shadedColor[0];
          atlasPixels[atlasIndex + 1] = shadedColor[1];
          atlasPixels[atlasIndex + 2] = shadedColor[2];
          atlasPixels[atlasIndex + 3] = 255;
        }
      }

      bakedQuads.push({
        name: `Cell_${String(localIndex).padStart(3, '0')}`,
        center: quadCenter,
        orientation: basisToQuaternion(rightAxis, upAxis, surfaceNormal),
        worldWidth: quadWorldWidth,
        worldHeight: quadWorldHeight,
        tileOriginX,
        tileOriginY
      });
    }

    atlasContext.putImageData(atlasImage, 0, 0);
    return { bakedQuads, atlasCanvas, atlasWidth, atlasHeight };
  }

  function addSphereToBlockbenchProject({ sphereName, sphereCenter, sphereRadius, subdivisionLevel, tilePixelSize, colorSampler, cubeToDelete }) {
    const allDirections = buildIcosphereDirections(subdivisionLevel);
    const allIndices = allDirections.map((_, index) => index);
    const { bakedQuads, atlasCanvas, atlasWidth, atlasHeight } = buildGoldbergSphereAtlas(
      allDirections,
      allIndices,
      sphereRadius,
      tilePixelSize,
      colorSampler
    );

    const createdCubes = [];
    Undo.initEdit({ elements: createdCubes, outliner: true, textures: [] });

    const sphereTexture = new Texture({ name: `${sphereName}_sphere.png` });
    sphereTexture.uv_width = atlasWidth;
    sphereTexture.uv_height = atlasHeight;
    sphereTexture.fromDataURL(atlasCanvas.toDataURL('image/png'), () => {
      sphereTexture.uv_width = atlasWidth;
      sphereTexture.uv_height = atlasHeight;
      Canvas.updateAll();
    }).add(false);

    const pivotGroup = new Group({
      name: `${sphereName}_Pivot`,
      origin: sphereCenter.slice(),
      autouv: 1
    }).init();

    for (const quad of bakedQuads) {
      const worldX = sphereCenter[0] + quad.center[0];
      const worldY = sphereCenter[1] + quad.center[1];
      const worldZ = sphereCenter[2] + quad.center[2];

      const quadElement = new Cube({
        name: quad.name,
        autouv: 0,
        box_uv: false,
        origin: [worldX, worldY, worldZ],
        rotation: quaternionToBlockbenchDegrees(quad.orientation),
        stretch: [
          +(quad.worldWidth / tilePixelSize).toFixed(6),
          +(quad.worldHeight / tilePixelSize).toFixed(6),
          1
        ],
        from: [worldX - tilePixelSize / 2, worldY - tilePixelSize / 2, worldZ],
        to: [worldX + tilePixelSize / 2, worldY + tilePixelSize / 2, worldZ]
      });

      quadElement.shading_mode = 'fullbright';
      quadElement.shade = false;
      quadElement.double_sided = false;

      for (const unusedSide of ['north', 'east', 'west', 'up', 'down']) {
        quadElement.faces[unusedSide].texture = null;
        quadElement.faces[unusedSide].uv = [0, 0, 0, 0];
      }
      quadElement.faces.south.texture = sphereTexture.uuid;
      quadElement.faces.south.uv = [
        quad.tileOriginX,
        quad.tileOriginY,
        quad.tileOriginX + tilePixelSize,
        quad.tileOriginY + tilePixelSize
      ];

      quadElement.addTo(pivotGroup).init();
      createdCubes.push(quadElement);
    }

    if (cubeToDelete) {
      cubeToDelete.remove();
    }

    Undo.finishEdit(`Create Hytale Sphere (${bakedQuads.length} faces)`);
    Canvas.updateAll();

    const totalProjectNodes = Cube.all.length + Group.all.length;
    if (totalProjectNodes > 255) {
      Blockbench.showQuickMessage(
        `Created ${bakedQuads.length}-face sphere! Warning: total nodes (${totalProjectNodes}) > 255 Hytale cap: try Goldberg 162 or 92.`,
        4500
      );
    } else {
      Blockbench.showQuickMessage(`Created ${bakedQuads.length}-face Hytale sphere (${totalProjectNodes}/255 nodes)!`, 2800);
    }
  }

  const crcLookupTable = (() => {
    const table = new Uint32Array(256);
    for (let entry = 0; entry < 256; entry++) {
      let checksum = entry;
      for (let bit = 0; bit < 8; bit++) {
        checksum = (checksum & 1) ? (0xedb88320 ^ (checksum >>> 1)) : (checksum >>> 1);
      }
      table[entry] = checksum >>> 0;
    }
    return table;
  })();

  function computeCrc32(bytes) {
    let checksum = 0xffffffff;
    for (let index = 0; index < bytes.length; index++) {
      checksum = crcLookupTable[(checksum ^ bytes[index]) & 0xff] ^ (checksum >>> 8);
    }
    return (checksum ^ 0xffffffff) >>> 0;
  }

  function packageFilesAsZip(fileEntries) {
    const textEncoder = new TextEncoder();
    const localFileParts = [];
    const directoryEntries = [];
    let byteOffset = 0;

    for (const { name, data } of fileEntries) {
      const nameBytes = textEncoder.encode(name);
      const contentBytes = data instanceof Uint8Array ? data : textEncoder.encode(data);
      const checksum = computeCrc32(contentBytes);

      const localHeader = new Uint8Array(30 + nameBytes.length);
      const localView = new DataView(localHeader.buffer);
      localView.setUint32(0, 0x04034b50, true);
      localView.setUint16(4, 20, true);
      localView.setUint32(14, checksum, true);
      localView.setUint32(18, contentBytes.length, true);
      localView.setUint32(22, contentBytes.length, true);
      localView.setUint16(26, nameBytes.length, true);
      localHeader.set(nameBytes, 30);
      localFileParts.push(localHeader, contentBytes);

      const directoryHeader = new Uint8Array(46 + nameBytes.length);
      const directoryView = new DataView(directoryHeader.buffer);
      directoryView.setUint32(0, 0x02014b50, true);
      directoryView.setUint16(4, 20, true);
      directoryView.setUint16(6, 20, true);
      directoryView.setUint32(16, checksum, true);
      directoryView.setUint32(20, contentBytes.length, true);
      directoryView.setUint32(24, contentBytes.length, true);
      directoryView.setUint16(28, nameBytes.length, true);
      directoryView.setUint32(42, byteOffset, true);
      directoryHeader.set(nameBytes, 46);
      directoryEntries.push(directoryHeader);

      byteOffset += localHeader.length + contentBytes.length;
    }

    const directoryByteSize = directoryEntries.reduce((sum, entry) => sum + entry.length, 0);
    const endOfDirectory = new Uint8Array(22);
    const endView = new DataView(endOfDirectory.buffer);
    endView.setUint32(0, 0x06054b50, true);
    endView.setUint16(8, fileEntries.length, true);
    endView.setUint16(10, fileEntries.length, true);
    endView.setUint32(12, directoryByteSize, true);
    endView.setUint32(16, byteOffset, true);

    return new Blob([...localFileParts, ...directoryEntries, endOfDirectory], { type: 'application/zip' });
  }

  function buildSpinAnimationFile() {
    return {
      duration: 360,
      holdLastKeyframe: false,
      nodeAnimations: {
        Pivot: {
          position: [],
          orientation: [
            { time: 0, delta: { x: 0, y: 0, z: 0, w: 1 }, interpolationType: 'linear' },
            { time: 90, delta: { x: 0, y: 0.707107, z: 0, w: 0.707107 }, interpolationType: 'linear' },
            { time: 180, delta: { x: 0, y: 1, z: 0, w: 0 }, interpolationType: 'linear' },
            { time: 270, delta: { x: 0, y: 0.707107, z: 0, w: -0.707107 }, interpolationType: 'linear' },
            { time: 360, delta: { x: 0, y: 0, z: 0, w: -1 }, interpolationType: 'linear' }
          ],
          shapeStretch: [],
          shapeVisible: [],
          shapeUvOffset: []
        }
      }
    };
  }

  function buildBlockyModelFile(bakedQuads, sphereCenterOffset, tilePixelSize) {
    return {
      format: 'prop',
      lod: 'auto',
      nodes: [
        {
          id: '1',
          name: 'Pivot',
          position: {
            x: +sphereCenterOffset[0].toFixed(5),
            y: +sphereCenterOffset[1].toFixed(5),
            z: +sphereCenterOffset[2].toFixed(5)
          },
          orientation: { x: 0, y: 0, z: 0, w: 1 },
          shape: {
            type: 'none',
            offset: { x: 0, y: 0, z: 0 },
            stretch: { x: 1, y: 1, z: 1 },
            settings: {},
            textureLayout: {},
            unwrapMode: 'custom',
            visible: true,
            doubleSided: false,
            shadingMode: 'fullbright'
          },
          children: bakedQuads.map((quad, index) => ({
            id: String(index + 2),
            name: quad.name,
            position: {
              x: +quad.center[0].toFixed(5),
              y: +quad.center[1].toFixed(5),
              z: +quad.center[2].toFixed(5)
            },
            orientation: quad.orientation,
            shape: {
              type: 'quad',
              offset: { x: 0, y: 0, z: 0 },
              stretch: {
                x: +(quad.worldWidth / tilePixelSize).toFixed(6),
                y: +(quad.worldHeight / tilePixelSize).toFixed(6),
                z: 1
              },
              settings: {
                size: { x: tilePixelSize, y: tilePixelSize },
                normal: '+Z'
              },
              textureLayout: {
                front: {
                  offset: { x: quad.tileOriginX, y: quad.tileOriginY },
                  mirror: { x: false, y: false },
                  angle: 0
                }
              },
              unwrapMode: 'custom',
              visible: true,
              doubleSided: false,
              shadingMode: 'fullbright'
            },
            children: []
          }))
        }
      ]
    };
  }

  function exportCanvasToPngBytes(canvas) {
    return new Promise(resolve => {
      canvas.toBlob(blob => {
        blob.arrayBuffer().then(buffer => resolve(new Uint8Array(buffer)));
      }, 'image/png');
    });
  }

  function promptForImageFile() {
    return new Promise(resolve => {
      const fileInput = document.createElement('input');
      fileInput.type = 'file';
      fileInput.accept = 'image/*';
      fileInput.onchange = () => {
        const chosenFile = fileInput.files[0];
        if (!chosenFile) {
          resolve(null);
          return;
        }
        const objectUrl = URL.createObjectURL(chosenFile);
        const loadedImage = new Image();
        loadedImage.onload = () => {
          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = loadedImage.width;
          tempCanvas.height = loadedImage.height;
          const context = tempCanvas.getContext('2d');
          context.drawImage(loadedImage, 0, 0);
          const imageData = context.getImageData(0, 0, loadedImage.width, loadedImage.height);
          URL.revokeObjectURL(objectUrl);
          resolve(imageData);
        };
        loadedImage.src = objectUrl;
      };
      fileInput.click();
    });
  }

  function openSpherizeDialog() {
    const selectedCubes = Cube.selected.slice();
    if (!selectedCubes.length) {
      Blockbench.showQuickMessage('Select at least one cube to spherize!', 2500);
      return;
    }

    const existingNodeCount = Cube.all.length - selectedCubes.length;
    new Dialog({
      id: 'hytale_spherize_dialog',
      title: 'Spherize Selected Cube(s) -> Hytale Goldberg Sphere',
      form: {
        info: {
          type: 'info',
          text: `Selected ${selectedCubes.length} cube(s). Existing model nodes: ${existingNodeCount} / 255.`
        },
        subdivisionLevel: {
          label: 'Resolution',
          type: 'select',
          value: '5',
          options: {
            '2': 'Goldberg 42 (42 quads: small parts / heads)',
            '3': 'Goldberg 92 (92 quads: medium)',
            '4': 'Goldberg 162 (162 quads: high, leaves spare nodes)',
            '5': 'Goldberg 252 (252 quads: max single-model detail, 1.15% err)'
          }
        },
        tilePixelSize: {
          label: 'Tile Resolution',
          type: 'select',
          value: '64',
          options: {
            '32': '32x32 px/face',
            '64': '64x64 px/face'
          }
        },
        deleteOriginal: {
          label: 'Delete original cube(s)',
          type: 'checkbox',
          value: true
        }
      },
      onConfirm(form) {
        const subdivisionLevel = Number(form.subdivisionLevel);
        const tilePixelSize = Number(form.tilePixelSize);

        for (const cube of selectedCubes) {
          const sphereCenter = [
            (cube.from[0] + cube.to[0]) / 2,
            (cube.from[1] + cube.to[1]) / 2,
            (cube.from[2] + cube.to[2]) / 2
          ];
          const width = Math.abs(cube.to[0] - cube.from[0]) * Math.abs((cube.stretch && cube.stretch[0]) || 1);
          const height = Math.abs(cube.to[1] - cube.from[1]) * Math.abs((cube.stretch && cube.stretch[1]) || 1);
          const depth = Math.abs(cube.to[2] - cube.from[2]) * Math.abs((cube.stretch && cube.stretch[2]) || 1);
          const sphereRadius = Math.max(width, height, depth) / 2 || 16;

          addSphereToBlockbenchProject({
            sphereName: cube.name || 'Sphere',
            sphereCenter,
            sphereRadius,
            subdivisionLevel,
            tilePixelSize,
            colorSampler: createCubeFaceColorSampler(cube),
            cubeToDelete: form.deleteOriginal ? cube : null
          });
        }
      }
    }).show();
  }

  function openAddSphereDialog() {
    new Dialog({
      id: 'hytale_add_sphere_dialog',
      title: 'Add Hytale Goldberg Sphere',
      form: {
        sphereName: { label: 'Name', type: 'text', value: 'HySphere' },
        diameter: { label: 'Diameter (units; 32 = 1 block: any size)', type: 'number', value: 32, min: 0.5, step: 1 },
        centerY: { label: 'Center Y', type: 'number', value: 16 },
        subdivisionLevel: {
          label: 'Detail (Goldberg Faces)',
          type: 'select',
          value: '5',
          options: {
            '1': 'Dodecahedron 12 (12 quads: stylized low-poly)',
            '2': 'Goldberg 42 (42 quads: small parts / heads)',
            '3': 'Goldberg 92 (92 quads: medium)',
            '4': 'Goldberg 162 (162 quads: high, leaves spare nodes)',
            '5': 'Goldberg 252 (252 quads: max single-model detail, 1.15% err)'
          }
        },
        textureSource: {
          label: 'Texture Source',
          type: 'select',
          value: 'earth',
          options: {
            equirect: 'Equirectangular PNG/JPG (browse...)',
            solid: 'Blank Paintable Surface',
            earth: 'Preset: Earth',
            lava: 'Preset: Lava Orb',
            grid: 'Preset: Studio Grid'
          }
        },
        tilePixelSize: {
          label: 'Tile Resolution',
          type: 'select',
          value: '64',
          options: {
            '32': '32x32 px/face',
            '64': '64x64 px/face'
          }
        }
      },
      async onConfirm(form) {
        let colorSampler;
        if (form.textureSource === 'equirect') {
          const imageData = await promptForImageFile();
          if (!imageData) {
            return;
          }
          colorSampler = createEquirectangularColorSampler(imageData);
        } else {
          colorSampler = createPresetColorSampler(form.textureSource);
        }

        addSphereToBlockbenchProject({
          sphereName: form.sphereName || 'HySphere',
          sphereCenter: [0, Number(form.centerY) || 16, 0],
          sphereRadius: (Number(form.diameter) || 32) / 2,
          subdivisionLevel: Number(form.subdivisionLevel),
          tilePixelSize: Number(form.tilePixelSize),
          colorSampler,
          cubeToDelete: null
        });
      }
    }).show();
  }

  function splitSphereAcrossBlocks(gridSize, startingSubdivision) {
    let subdivisionLevel = startingSubdivision;
    let allDirections = [];
    let blockBuckets = {};

    while (subdivisionLevel >= 2) {
      allDirections = buildIcosphereDirections(subdivisionLevel);
      blockBuckets = {};

      for (let index = 0; index < allDirections.length; index++) {
        const direction = allDirections[index];
        const blockX = Math.min(gridSize - 1, Math.max(0, Math.floor((direction[0] + 1) * 0.5 * gridSize)));
        const blockY = Math.min(gridSize - 1, Math.max(0, Math.floor((direction[1] + 1) * 0.5 * gridSize)));
        const blockZ = Math.min(gridSize - 1, Math.max(0, Math.floor((direction[2] + 1) * 0.5 * gridSize)));
        const bucketKey = `${blockX}_${blockY}_${blockZ}`;
        if (!blockBuckets[bucketKey]) {
          blockBuckets[bucketKey] = [];
        }
        blockBuckets[bucketKey].push(index);
      }

      const largestBlockFaceCount = Math.max(...Object.values(blockBuckets).map(list => list.length));
      if (largestBlockFaceCount <= 253) {
        break;
      }
      subdivisionLevel--;
    }

    return { allDirections, blockBuckets };
  }

  function openMultiblockExportDialog() {
    new Dialog({
      id: 'hytale_multiblock_sphere_dialog',
      title: 'Export Multiblock Hytale Sphere Pack (.zip)',
      form: {
        baseBlockId: { label: 'Base Block ID', type: 'text', value: 'HySphere_Custom' },
        gridSize: {
          label: 'Sphere Diameter (blocks: any N×N×N, e.g. 2, 3, 4, 5...)',
          type: 'number',
          value: 2,
          min: 1,
          max: 16,
          step: 1
        },
        faceDensity: {
          label: 'Face Density',
          type: 'select',
          value: 'max',
          options: {
            max: 'Maximum (auto-fills <=253 nodes/block)',
            balanced: 'Balanced (~60% faces, faster bake & smaller files)',
            light: 'Lightweight (~30% faces, retro faceted look)'
          }
        },
        textureSource: {
          label: 'Texture Source',
          type: 'select',
          value: Cube.selected.length ? 'cube' : 'equirect',
          options: {
            cube: 'Selected Blockbench Cube (6-face cubemap)',
            equirect: 'Equirectangular PNG/JPG (browse...)',
            earth: 'Preset: Earth',
            lava: 'Preset: Lava Orb',
            grid: 'Preset: Studio Grid'
          }
        },
        includeSpin: {
          label: 'Include 360° Spin Animation (Spin.blockyanim)',
          type: 'checkbox',
          value: true
        }
      },
      async onConfirm(form) {
        const baseBlockId = (form.baseBlockId || 'HySphere_Custom').replace(/[^A-Za-z0-9_]/g, '_');
        let colorSampler;

        if (form.textureSource === 'cube') {
          if (!Cube.selected.length) {
            Blockbench.showQuickMessage('Select a cube first!', 2500);
            return;
          }
          colorSampler = createCubeFaceColorSampler(Cube.selected[0]);
        } else if (form.textureSource === 'equirect') {
          const imageData = await promptForImageFile();
          if (!imageData) {
            return;
          }
          colorSampler = createEquirectangularColorSampler(imageData);
        } else {
          colorSampler = createPresetColorSampler(form.textureSource);
        }

        const gridSize = Math.max(1, Math.round(Number(form.gridSize) || 2));
        const sphereRadius = gridSize * 16.0;
        const tilePixelSize = gridSize <= 2 ? 64 : 32;
        const densityMultiplier = form.faceDensity === 'light' ? 0.55 : (form.faceDensity === 'balanced' ? 0.78 : 1.0);
        const startingSubdivision = Math.max(
          2,
          Math.min(36, Math.round((gridSize === 1 ? 5 : gridSize * 6.5) * densityMultiplier))
        );

        const { allDirections, blockBuckets } = splitSphereAcrossBlocks(gridSize, startingSubdivision);
        const totalBlockCount = Object.keys(blockBuckets).length;
        Blockbench.showQuickMessage(
          `Baking ${gridSize}x${gridSize}x${gridSize} sphere (${allDirections.length} faces across ${totalBlockCount} blocks)...`,
          3500
        );

        const zipEntries = [
          {
            name: 'manifest.json',
            data: JSON.stringify({
              Group: 'HySpheres',
              Name: baseBlockId,
              Version: '1.0.0',
              Description: `${gridSize}x${gridSize}x${gridSize} Goldberg sphere (${allDirections.length} faces, ${totalBlockCount} blocks).`,
              Authors: [{ Name: 'HySpheres' }],
              ServerVersion: '*'
            }, null, 2)
          }
        ];

        if (form.includeSpin) {
          zipEntries.push({
            name: `Common/Blocks/${baseBlockId}/Spin.blockyanim`,
            data: JSON.stringify(buildSpinAnimationFile(), null, 2)
          });
        }

        const prefabBlocks = [];
        for (const [bucketKey, faceIndices] of Object.entries(blockBuckets)) {
          const [blockX, blockY, blockZ] = bucketKey.split('_').map(Number);
          const sphereCenterOffset = [
            ((gridSize - 1) / 2 - blockX) * 32,
            (gridSize / 2 - blockY) * 32,
            ((gridSize - 1) / 2 - blockZ) * 32
          ];
          const { bakedQuads, atlasCanvas } = buildGoldbergSphereAtlas(
            allDirections,
            faceIndices,
            sphereRadius,
            tilePixelSize,
            colorSampler
          );
          const partBlockId = gridSize === 1 ? baseBlockId : `${baseBlockId}_${blockX}${blockY}${blockZ}`;
          const modelJson = buildBlockyModelFile(bakedQuads, sphereCenterOffset, tilePixelSize);

          zipEntries.push({
            name: `Common/Blocks/${baseBlockId}/${partBlockId}/Model.blockymodel`,
            data: JSON.stringify(modelJson)
          });
          zipEntries.push({
            name: `Common/Blocks/${baseBlockId}/${partBlockId}/Texture.png`,
            data: await exportCanvasToPngBytes(atlasCanvas)
          });

          const blockType = {
            BlockParticleSetId: 'Stone',
            BlockSoundSetId: 'Stone',
            PhysicalMaterialId: 'Stone',
            CustomModel: `Blocks/${baseBlockId}/${partBlockId}/Model.blockymodel`,
            CustomModelTexture: [{ Texture: `Blocks/${baseBlockId}/${partBlockId}/Texture.png`, Weight: 1 }],
            DrawType: 'Model',
            Flags: {},
            Material: 'Solid',
            Opacity: 'Transparent',
            VariantRotation: 'NESW',
            ParticleColor: '#4488cc',
            TextureComputedColor: '#4488cc',
            Support: { Down: [{ Support: 'Ignored' }] }
          };

          if (form.includeSpin) {
            blockType.CustomModelAnimation = `Blocks/${baseBlockId}/Spin.blockyanim`;
            blockType.Looping = true;
          }

          zipEntries.push({
            name: `Server/Item/Items/${baseBlockId}/${partBlockId}.json`,
            data: JSON.stringify({
              PlayerAnimationsId: 'Block',
              Categories: gridSize === 1 ? ['Blocks.Deco'] : [],
              Icon: 'Icons/ItemsGenerated/Furniture_Ancient_Statue.png',
              BlockType: blockType,
              Tags: { Type: ['Furniture'] },
              Scale: 1.0,
              ItemSoundSetId: 'ISS_Blocks_Stone',
              MaxStack: 64
            }, null, 2)
          });

          if (gridSize > 1) {
            prefabBlocks.push({
              x: blockX - Math.floor(gridSize / 2),
              y: blockY,
              z: blockZ - Math.floor(gridSize / 2),
              name: partBlockId
            });
          }
        }

        if (gridSize > 1) {
          const prefabName = `${baseBlockId}_${gridSize}x${gridSize}x${gridSize}`;
          zipEntries.push({
            name: `Server/Prefabs/HySpheres/${prefabName}.prefab.json`,
            data: JSON.stringify({
              version: 8,
              blockIdVersion: 11,
              anchorX: 0,
              anchorY: 0,
              anchorZ: 0,
              blocks: prefabBlocks
            }, null, 2)
          });
          zipEntries.push({
            name: `Server/PrefabList/${baseBlockId}.json`,
            data: JSON.stringify({
              Prefabs: [{ RootDirectory: 'Asset', Path: `HySpheres/${prefabName}` }]
            }, null, 2)
          });
          zipEntries.push({
            name: `Server/Item/Items/${baseBlockId}/${baseBlockId}.json`,
            data: JSON.stringify({
              PlayerAnimationsId: 'Block',
              Categories: ['Blocks.Deco'],
              Icon: 'Icons/ItemsGenerated/Furniture_Ancient_Statue.png',
              MaxStack: 64,
              BlockType: { PrefabListAssetId: baseBlockId }
            }, null, 2)
          });
        }

        const zipBlob = packageFilesAsZip(zipEntries);
        const downloadLink = document.createElement('a');
        downloadLink.href = URL.createObjectURL(zipBlob);
        downloadLink.download = `${baseBlockId}_${gridSize}x${gridSize}x${gridSize}_HytaleMod.zip`;
        downloadLink.click();
        setTimeout(() => URL.revokeObjectURL(downloadLink.href), 5000);
        Blockbench.showQuickMessage(
          `Exported ${downloadLink.download} (${totalBlockCount} blocks, ${allDirections.length} faces)!`,
          3500
        );
      }
    }).show();
  }

  function ensureHytaleFormat(onFormatReady) {
    if (typeof Format !== 'undefined' && Format && SUPPORTED_HYTALE_FORMATS.includes(Format.id)) {
      return onFormatReady();
    }

    new Dialog({
      id: 'hytale_spheres_format_prompt',
      title: 'Hytale Format Required',
      lines: [
        'HySpheres works in <b>Hytale Prop</b> or <b>Hytale Character</b> projects (requires the official Hytale Blockbench plugin).',
        'Create a new Hytale Prop project now?'
      ],
      confirmText: 'New Hytale Prop',
      onConfirm() {
        if (Formats && Formats.hytale_prop) {
          Formats.hytale_prop.new();
          setTimeout(onFormatReady, 150);
        } else {
          Blockbench.showQuickMessage('Install the official Hytale plugin in File -> Plugins first!', 3500);
        }
      }
    }).show();
  }

  function openQuickGuideDialog() {
    new Dialog({
      id: 'hytale_spheres_guide',
      title: 'Hytale Spheres: Quick Guide',
      lines: [
        '<b>1. Spherize Selected Cube:</b> Paint any cube in Blockbench, select it, and run <i>Spherize Selected Cube</i>. All 6 faces wrap cleanly onto a Goldberg sphere.',
        '<b>2. Add New Sphere:</b> Drop in any <b>2:1 equirectangular PNG</b> (planet/world map) or choose <i>Blank Paintable</i> to paint directly in Blockbench.',
        '<b>3. Node Budget (&le;255):</b> Use <b>Goldberg 252</b> for a standalone 1-block orb, or <b>162 / 92 / 42</b> to leave room for rings, stands, or limbs.',
        '<b>4. Giant Spheres (1,442 / 4,002 faces):</b> Use <i>Export Multiblock Hytale Sphere</i> to export a ready-to-drop 2x2x2 or 3x3x3 Hytale mod .zip with synced Spin.blockyanim.',
        '<b>5. Block JSON Tip:</b> Always keep <code>"Opacity": "Transparent"</code> in your BlockType JSON so Hytale renders the alpha-cutout hex edges cleanly.'
      ],
      singleButton: true
    }).show();
  }

  Plugin.register(PLUGIN_ID, {
    title: 'Hytale Spheres',
    author: 'KingTalon23',
    icon: 'icon.svg',
    description: 'Turn any painted Blockbench cube or equirectangular texture into true vanilla Hytale .blockymodel Goldberg spheres (any diameter or NxNxN multiblock).',
    tags: ['Hytale'],
    version: '1.0.0',
    min_version: '4.8.0',
    variant: 'both',
    repository: 'https://github.com/King-Talon23/HYspheres',
    bug_tracker: 'https://github.com/King-Talon23/HYspheres/issues',
    onload() {
      const spherizeAction = new Action('hytale_spherize_cube', {
        name: 'Spherize Selected Cube(s)...',
        description: 'Project a painted cube (all 6 faces) onto a Hytale Goldberg sphere',
        icon: 'blur_circular',
        category: 'edit',
        click: () => ensureHytaleFormat(openSpherizeDialog)
      });
      const addSphereAction = new Action('hytale_add_sphere', {
        name: 'Add Hytale Goldberg Sphere...',
        description: 'Generate a sphere from an equirectangular PNG, blank surface, or preset',
        icon: 'language',
        category: 'edit',
        click: () => ensureHytaleFormat(openAddSphereDialog)
      });
      const exportMultiblockAction = new Action('hytale_export_multiblock_sphere', {
        name: 'Export Giant Multiblock Sphere (.zip)...',
        description: 'Export any NxNxN multiblock sphere as a ready-to-drop Hytale Asset Pack',
        icon: 'public',
        category: 'file',
        click: () => ensureHytaleFormat(openMultiblockExportDialog)
      });
      const quickGuideAction = new Action('hytale_spheres_help', {
        name: 'Quick Guide & Node Budget Tips',
        icon: 'help_outline',
        category: 'edit',
        click: openQuickGuideDialog
      });

      registeredActions.push(spherizeAction, addSphereAction, exportMultiblockAction, quickGuideAction);
      MenuBar.addAction({
        id: 'hytale_spheres_submenu',
        name: 'Hytale Spheres',
        icon: 'language',
        children: [spherizeAction, addSphereAction, exportMultiblockAction, '_', quickGuideAction]
      }, 'tools');
    },
    onunload() {
      MenuBar.removeAction('tools.hytale_spheres_submenu');
      registeredActions.forEach(action => action.delete());
      registeredActions.length = 0;
    }
  });
})();
